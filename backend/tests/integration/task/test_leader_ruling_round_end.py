"""A project leader's rulings end a round (spec leader-rulings "裁定和仲裁者的留下同樣的結果"; spec
03-03 §試標完成條件).

An arbiter's are in ``test_arbitration_round_end.py``.
"""

from collections.abc import Iterator

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.run_progress import ReviewCounts
from app.modules.task.service.run_progress_reader import REVIEW_PROGRESS
from tests.factories.tasks import add_membership
from tests.support.annotation_list import ok_data
from tests.support.arbitration import arbitration_body
from tests.support.closing import (
    assert_review_counts_hold,
    assert_two_last_actions_complete_once,
    run_state,
)
from tests.support.leader_rulings import RULE, Ruler, let_arbitrate, ruler_of
from tests.support.mail import PublishSpy
from tests.support.review_sending import ONE, kept, running_of
from tests.support.ruling import court

pytestmark = pytest.mark.integration

RUNNING, WAITING = "dry_run_in_progress", "waiting_iaa_confirmation"
DISPUTE = {ONE: {"decision": "bypass", "reason": "made up"}}


@pytest.fixture(autouse=True)
def _sent(monkeypatch: pytest.MonkeyPatch) -> Iterator[PublishSpy]:
    """Record what is sent to the queue."""
    yield PublishSpy().install(monkeypatch)


async def test_the_last_two_rulings_end_the_round_once(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 負責人的裁定讓回合結束: two leaders at once, on two connections."""
    db = audit_db
    where = await court(audit_client, db, slots=2)
    one, other = where.floor.slots
    for unit in where.floor.slots:
        await where.jia.sent(unit, DISPUTE)
    await let_arbitrate(where.floor)
    also = (
        await add_membership(
            db,
            task_id=where.floor.ready.id,
            user_id=where.other.user_id,
            task_role="project_leader",
        )
    ).id
    await db.commit()
    first, second = ruler_of(where.floor), Ruler(where.floor, where.other.browser)
    running, body = await running_of(db, where.floor), arbitration_body()

    answers = await assert_two_last_actions_complete_once(
        migrated_engine,
        db,
        running,
        first.ask(RULE, unit=one, content=body),
        second.ask(RULE, unit=other, content=body),
    )

    for answer in answers:
        assert ok_data(answer) == {"state": "finalized", "exceptionCount": 0}
        assert "round" not in answer.text.lower()
    now = await kept(db)
    assert len(now.finals) == 2
    ruled_by = {each.ruled_by_membership_id for each in now.votes}
    assert also in ruled_by and len(ruled_by) == 2
    assert (await run_state(db, running)).jobs[0] in ruled_by


async def test_an_item_that_he_leaves_keeps_the_round_open(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """The same scenario, the other time: the only dispute, and nobody's side. Resolving it ends
    the round."""
    db = audit_db
    where = await court(audit_client, db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    await let_arbitrate(where.floor)
    ruler, running = ruler_of(where.floor), await running_of(db, where.floor)

    await ruler.rule(unit, "neither")

    left = await assert_review_counts_hold(
        REVIEW_PROGRESS, db, where.floor.ready.id, where.floor.work.run_id, open_dispute=True
    )
    await db.commit()
    assert left == ReviewCounts(pending_review=0, disputed=1, exceptions=1)
    assert (await run_state(db, running)).status == RUNNING
    await ruler.leader.decide(unit, 1)
    assert (await run_state(db, running)).status == WAITING
