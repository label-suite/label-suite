"""Real rulings end a round (spec review-arbitration "一次送出整個單位而且不能改"; spec 03-03
§試標完成條件).

The conditions that have nothing to do with rulings are in ``test_review_round_end.py`` and
``test_round_completion.py``.
"""

from collections.abc import Iterator

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.run_progress import ReviewCounts
from app.modules.task.service.run_progress_reader import REVIEW_PROGRESS
from tests.support.annotation_list import ok_data
from tests.support.arbitration import arbitration_body, ruled
from tests.support.closing import (
    assert_review_counts_hold,
    assert_two_last_actions_complete_once,
    run_state,
)
from tests.support.mail import PublishSpy
from tests.support.review_sending import ONE, kept, running_of
from tests.support.review_workspace import ARBITRATION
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
    """Scenario: 最後一個爭議讓回合結束: two arbiters at once, on two connections."""
    db = audit_db
    where = await court(audit_client, db, slots=2)
    one, other = where.floor.slots
    for unit in where.floor.slots:
        await where.jia.sent(unit, DISPUTE)
    running, body = await running_of(db, where.floor), arbitration_body()

    answers = await assert_two_last_actions_complete_once(
        migrated_engine,
        db,
        running,
        where.arbiter.ask(ARBITRATION, unit=one, content=body),
        where.other.ask(ARBITRATION, unit=other, content=body),
    )

    for answer in answers:
        assert ok_data(answer)["state"] == "finalized"
        assert "round" not in answer.text.lower()
    state = await run_state(db, running)
    assert state.jobs[0] in (where.arbiter.member, where.other.member)
    assert len((await kept(db)).finals) == 2


async def test_an_item_that_is_left_to_the_leader_keeps_the_round_open(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 最後一個爭議讓回合結束, the other time: the only dispute, and nobody\'s side."""
    db = audit_db
    where = await court(audit_client, db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, DISPUTE)

    await where.settle(unit, ruled(choice="neither"))

    left = await assert_review_counts_hold(
        REVIEW_PROGRESS, db, where.floor.ready.id, where.floor.work.run_id, open_dispute=True
    )
    await db.commit()
    assert left == ReviewCounts(pending_review=0, disputed=1, exceptions=1)
    assert (await run_state(db, await running_of(db, where.floor))).status == RUNNING


async def test_a_ruling_that_settles_the_last_unit_ends_the_round(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    where = await court(audit_client, audit_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, DISPUTE)

    await where.settle(unit)

    assert (await run_state(audit_db, await running_of(audit_db, where.floor))).status == WAITING
