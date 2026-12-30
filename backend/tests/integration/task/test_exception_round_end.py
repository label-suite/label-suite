"""Resolving the last exception ends a round (spec exception-pool "一次確認全部寫入或什麼都不留";
spec 03-03 §試標完成條件).

The conditions that have nothing to do with exceptions are in ``test_review_round_end.py`` and
``test_round_completion.py``.
"""

from collections.abc import Iterator

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.run_progress import ReviewCounts
from app.modules.task.service.run_progress_reader import REVIEW_PROGRESS
from tests.support.annotation_list import ok_data
from tests.support.closing import (
    assert_review_counts_hold,
    assert_two_last_actions_complete_once,
    run_state,
)
from tests.support.exceptions import (
    RESOLUTION,
    another_leader,
    leader_of,
    leave_open,
    resolution_body,
)
from tests.support.mail import PublishSpy
from tests.support.review_sending import ONE, kept, running_of
from tests.support.ruling import court

pytestmark = pytest.mark.integration

DISPUTE = {ONE: {"decision": "bypass", "reason": "made up"}}


@pytest.fixture(autouse=True)
def _sent(monkeypatch: pytest.MonkeyPatch) -> Iterator[PublishSpy]:
    """Record what is sent to the queue."""
    yield PublishSpy().install(monkeypatch)


@pytest.mark.parametrize("last", ["reviewer", "exclude"])
async def test_the_last_two_exceptions_end_the_round_once(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    last: str,
) -> None:
    """Scenario: 例外讓回合結束: two leaders at once, on two connections; also when one
    of the two is left out and has no answer."""
    db = audit_db
    where = await court(audit_client, db, slots=2)
    for unit in where.floor.slots:
        await where.jia.sent(unit, DISPUTE)
        await leave_open(where, unit, 0)
    running, leader = await running_of(db, where.floor), leader_of(where.floor)
    another, [one, other] = await another_leader(where), await leader.ids()
    run_id, task_id = where.floor.work.run_id, where.floor.ready.id
    before = await assert_review_counts_hold(REVIEW_PROGRESS, db, task_id, run_id)

    answers = await assert_two_last_actions_complete_once(
        migrated_engine,
        db,
        running,
        leader.ask(RESOLUTION, item=one, content=resolution_body("annotator")),
        another.ask(RESOLUTION, item=other, content=resolution_body(last)),
    )

    assert before == ReviewCounts(pending_review=0, disputed=2, exceptions=2)
    for answer in answers:
        assert ok_data(answer)["hasBlocked"] is False
        assert "round" not in answer.text.lower()
    after = await assert_review_counts_hold(REVIEW_PROGRESS, db, task_id, run_id)
    assert after == ReviewCounts(0, 0, 0)
    assert len((await kept(db)).finals) == 2


async def test_one_that_is_left_keeps_the_round_open(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """The unit whose exception was resolved is settled, and the round waits for the other one."""
    where = await court(audit_client, audit_db, slots=2)
    for unit in where.floor.slots:
        await where.jia.sent(unit, DISPUTE)
        await leave_open(where, unit, 0)
    running, leader = await running_of(audit_db, where.floor), leader_of(where.floor)
    seen = []
    for item in await leader.ids():
        await leader.resolve(item)
        seen.append((await run_state(audit_db, running)).status)

    assert seen == ["dry_run_in_progress", "waiting_iaa_confirmation"]
