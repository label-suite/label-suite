"""The review numbers of member management (annotation-review-assignment D7).

Spec task-members "停用與移除在同一個動作裡交給作業與審核的後續處理", "審核指派區塊恆為唯讀".

They count the units of the cycle the task points at, which are all rounds since the task was last
a draft: they stay when the task is completed and are gone after it went back to draft. The reviews
are sent through the real route, but for those of the two cycles that are closed by hand.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task, TaskRunCycle
from tests.support.annotation_list import set_config
from tests.support.annotation_work import WHEN, WorkRun, add_record
from tests.support.closing import add_running_task, submit
from tests.support.frozen_settings import default_fragments
from tests.support.lifecycle import closure, send_closure
from tests.support.publications import ReadyTask, add_ready_task, end_round
from tests.support.review_floor import Floor
from tests.support.review_sending import floor_of, really_review
from tests.support.review_units import give_unit, review_unit
from tests.support.task_members import impact_path, overview
from tests.support.trial_rounds import RoundRow, add_result, add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration


async def _round(
    db: AsyncSession, task: ReadyTask, *, slots: int, ended: bool = False
) -> list[uuid.UUID]:
    """Publish a round with ``slots`` slots of the first annotator, all submitted."""
    holder = task.annotators[0]
    row: RoundRow = await add_trial_round(db, task.id, holders=[holder] * slots, ended=ended)
    for slot in row.slots:
        await add_record(db, WorkRun(task.id, row.cycle_id, row.run_id), slot, holder, "submitted")
    return list(row.slots)


async def _running_again(db: AsyncSession, task: ReadyTask) -> None:
    await db.execute(update(Task).where(Task.id == task.id).values(status="dry_run_in_progress"))
    await db.commit()


async def _numbers(
    task: ReadyTask, reviewer: uuid.UUID, *, disputed: int = 0
) -> tuple[dict[str, Any], int]:
    """Return the reviewer's load and the unassigned reviews; all three places must agree.

    ``disputed`` is how many items wait for an arbiter; none was left to the leader.
    """
    data = await overview(task.leader, task.id)
    (row,) = (r for r in data["members"]["items"] if r["id"] == str(reviewer))
    assigned = data["reviewAssignments"]
    (mine,) = (r for r in assigned["reviewers"] if r["membershipId"] == str(reviewer))
    impact = await task.leader.request("GET", impact_path(task.id, reviewer))
    load: dict[str, Any] = row["reviewLoad"]
    assert {key: mine[key] for key in load} == load
    assert impact.json()["data"]["pendingReviews"] == load["pending"]
    assert (assigned["disputesPending"], assigned["exceptionsPending"]) == (disputed, 0)
    return load, assigned["unassignedReviews"]


async def test_the_load_is_the_reviews_since_the_task_was_last_a_draft(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 審核負荷的已指派是推導值; every place says the same."""
    db = account_db
    task = await add_ready_task(client, db, reviewers=2, arbiters=0, status="dry_run_in_progress")
    reviewer, other = task.reviewers
    await set_config(db, task.id, output_configs=default_fragments("single_label"))
    floor = Floor(db, task, "dry_run", WorkRun(task.id, task.id, task.id), (), (), ())
    for slot in await _round(db, task, slots=4):
        await really_review(floor, slot, reviewer, settled=True)
    await close_current_cycle(db, task.id)
    await _running_again(db, task)
    (first,) = await _round(db, task, slots=1)
    # The last review of the round ends it.
    await really_review(floor, first, reviewer, settled=True)
    slots = await _round(db, task, slots=7)
    await _running_again(db, task)
    await really_review(floor, slots[0], reviewer, settled=True)
    await really_review(floor, slots[1], reviewer, times=2)
    for slot in slots[2:4]:
        await give_unit(db, slot, reviewer)
    await give_unit(db, slots[4], other)

    mine = await _numbers(task, reviewer, disputed=1)
    theirs = await _numbers(task, other, disputed=1)
    assert mine == ({"assigned": 5, "pending": 2, "completed": 3}, 2)
    assert theirs == ({"assigned": 1, "pending": 1, "completed": 0}, 2)


async def test_the_load_stays_when_the_cycle_is_completed_and_goes_with_a_draft(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The scope of the numbers, with a cycle that was closed by hand in each of the two ways."""
    db = account_db
    task = await add_ready_task(client, db, reviewers=1, arbiters=0, status="completed")
    (reviewer,) = task.reviewers
    slots = await _round(db, task, slots=3)
    for slot in slots[:2]:
        await review_unit(db, slot, reviewer, settled=True)
    closed = {"closed_at": WHEN, "close_reason": "completed"}
    await db.execute(update(TaskRunCycle).where(TaskRunCycle.task_id == task.id).values(**closed))
    await db.commit()

    assert await _numbers(task, reviewer) == ({"assigned": 2, "pending": 0, "completed": 2}, 1)

    await db.execute(
        update(TaskRunCycle)
        .where(TaskRunCycle.task_id == task.id)
        .values(closed_at=None, close_reason=None)
    )
    await db.commit()
    await close_current_cycle(db, task.id)

    assert await _numbers(task, reviewer) == ({"assigned": 0, "pending": 0, "completed": 0}, 0)


async def test_the_load_is_still_there_after_the_task_was_completed(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 任務完成後審核負荷仍在, through the real closures."""
    db = audit_db
    task = await add_running_task(audit_client, db, kind="official_run", held=3)
    await add_result(db, task.round_id, 0.8)
    other = await add_running_task(audit_client, db, held=1)
    for running, count in ((task, 3), (other, 1)):
        for slot in range(count):
            await submit(db, running, slot)
            reviewer = running.ready.reviewers[0]
            await really_review(
                await floor_of(db, running), running.slots[slot], reviewer, settled=True
            )
    await end_round(db, other.id)
    for running, load in ((task, 3), (other, 1)):
        (reviewer, _) = running.ready.reviewers
        expected = {"assigned": load, "pending": 0, "completed": load}
        assert await _numbers(running.ready, reviewer) == (expected, 0)

    completed = await send_closure(task.ready.leader, task.id, closure("completed"))
    returned = await send_closure(other.ready.leader, other.id, closure(reason="made up"))

    assert (completed.status_code, returned.status_code) == (201, 201)
    kept = {"assigned": 3, "pending": 0, "completed": 3}
    assert await _numbers(task.ready, task.ready.reviewers[0]) == (kept, 0)
    nothing = {"assigned": 0, "pending": 0, "completed": 0}
    for reviewer in other.ready.reviewers:
        assert await _numbers(other.ready, reviewer) == (nothing, 0)
