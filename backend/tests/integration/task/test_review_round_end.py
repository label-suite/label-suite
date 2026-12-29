"""Real reviews end a round and let a task be completed (spec review-submission "真的審核推動回合與
結案"; spec 03-03 §試標完成條件, §結案條件).

Every review goes through the real endpoint. The conditions that have nothing to do with reviews
are in ``test_round_completion.py`` and ``test_task_cycle_closure.py``.
"""

from collections.abc import Iterator

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskAnnotationAssignment, TaskTrialRound
from app.modules.task.run_progress import ReviewCounts
from app.modules.task.service.run_progress_reader import REVIEW_PROGRESS
from tests.support.annotation_list import ok_data
from tests.support.annotation_writes import label
from tests.support.closing import (
    RunningTask,
    assert_review_counts_hold,
    assert_two_last_actions_complete_once,
    run_state,
)
from tests.support.lifecycle import closure, send_closure
from tests.support.mail import PublishSpy
from tests.support.publications import overview_path
from tests.support.review_floor import Floor, add_floor
from tests.support.review_sending import ONE, desk, sender
from tests.support.review_units import give_unit
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

RUNNING, WAITING = "dry_run_in_progress", "waiting_iaa_confirmation"
DISPUTE = {ONE: {**label("negative"), "decision": "modify", "reason": "one"}}


@pytest.fixture(autouse=True)
def _sent(monkeypatch: pytest.MonkeyPatch) -> Iterator[PublishSpy]:
    """Record what is sent to the queue."""
    yield PublishSpy().install(monkeypatch)


async def _running(db: AsyncSession, floor: Floor) -> RunningTask:
    [round_id] = await db.scalars(
        select(TaskTrialRound.id).where(TaskTrialRound.task_run_cycle_id == floor.work.cycle_id)
    )
    await db.commit()
    return RunningTask(floor.ready, floor.kind, round_id, floor.work, floor.slots)


async def test_the_last_two_reviews_end_the_round_once(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """[03-03-S197] 試標五條都滿足才自動轉: two reviewers finish at once; the notice is #740's."""
    db = audit_db
    floor, jia = await desk(audit_client, db, slots=3)
    first, one, other = floor.slots
    yi = await sender(audit_client, floor, floor.reviewers[1])
    await give_unit(db, other, yi.who.member)
    running = await _running(db, floor)
    await jia.sent(first)
    assert (await run_state(db, running)).status == RUNNING
    bodies = [await jia.body(one), await yi.body(other)]

    answers = await assert_two_last_actions_complete_once(
        migrated_engine,
        db,
        running,
        jia.send_body(one, bodies[0]),
        yi.send_body(other, bodies[1]),
    )

    for answer in answers:
        assert set(ok_data(answer)) == {"state", "actionable"}
        assert ok_data(answer)["state"] == "finalized"
        assert "round" not in answer.text.lower()
    state = await run_state(db, running)
    assert state.records == ("trial_round_completed",)
    assert state.jobs[0] in (jia.who.member, yi.who.member)


async def test_a_dispute_keeps_the_round_open_until_it_is_settled(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """The counts hold with a real dispute, and with a unit nobody has."""
    db = audit_db
    floor, jia = await desk(audit_client, db, slots=2)
    disputed, waiting = floor.slots
    running = await _running(db, floor)
    await jia.sent(disputed, DISPUTE)
    await give_unit(db, waiting, None)

    left = await assert_review_counts_hold(
        REVIEW_PROGRESS, db, floor.ready.id, floor.work.run_id, open_dispute=True
    )
    await db.commit()
    assert left == ReviewCounts(pending_review=1, disputed=1, exceptions=0)
    await give_unit(db, waiting, jia.who.member)
    await jia.sent(waiting)
    between = await run_state(db, running)
    await jia.sent(disputed)

    assert (between.status, between.jobs) == (RUNNING, ())
    assert (await run_state(db, running)).status == WAITING


async def test_an_item_nobody_annotates_keeps_the_round_open(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S329] 未指派的試標作業擋住自動轉換, with every submitted unit really reviewed."""
    db = audit_db
    floor = await add_floor(audit_client, db, kind="dry_run", reviewers=1, slots=3, annotators=3)
    *submitted, unassigned = floor.slots
    jia = await sender(audit_client, floor, floor.reviewers[0])
    await floor.submit(0, 1)
    running = await _running(db, floor)
    await db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id == unassigned)
        .values(assignee_membership_id=None)
    )
    await db.commit()
    for slot in submitted:
        await jia.sent(slot)

    data = ok_data(await floor.ready.leader.request("GET", overview_path(floor.ready.id)))

    assert (await run_state(db, running)).status == RUNNING
    left = {
        each["key"]: each["actual"] for each in data["progress"]["conditions"] if not each["met"]
    }
    assert left == {"assignedWork": 1}


async def test_a_task_is_completed_once_its_last_unit_is_settled(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S202] 結案五條都滿足才完成; real arbitration and exceptions are #1350's."""
    db = audit_db
    floor, jia = await desk(audit_client, db, slots=2, kind="official_run")
    first, last = floor.slots
    leader, task_id = floor.ready.leader, floor.ready.id
    running = await _running(db, floor)
    await jia.sent(first)
    await jia.sent(last, DISPUTE)

    refused = await send_closure(leader, task_id, closure("completed"))
    between = await run_state(db, running)
    await jia.sent(last)
    done = await send_closure(leader, task_id, closure("completed"))

    body = assert_status(refused, 400, "TASK_CLOSURE_INVALID")
    assert [each["code"] for each in body["errors"]] == ["disputes_open"]
    assert between.status == "official_run_in_progress"
    assert done.status_code == 201, done.text
    assert (await run_state(db, running)).status == "completed"
