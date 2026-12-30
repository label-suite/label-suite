"""What state a review unit is in and who may know what of it (spec review-unit-state).

One expression answers for a single unit, for a filter and for the totals.
"""

import uuid
from collections import Counter
from dataclasses import astuple

import httpx
import pytest
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskAnnotationAssignment, TaskMembership
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.repository import (
    ReviewUnitRepository,
    ReviewUnitRow,
    RunProgressRepository,
    review_units,
    unit_state,
)
from app.modules.task.repository.arbitration_rules import dispute_standings
from app.modules.task.repository.reviewer_share import ReviewerShareRepository
from app.modules.task.service import REVIEW_PROGRESS
from app.modules.task.service.review_facts import ReviewLock, find_unit, review_lock
from app.modules.task.service.review_viewer import ReviewViewerReader
from tests.factories.tasks import add_membership
from tests.support.annotation_work import add_record
from tests.support.closing import RunningTask, add_running_task, exclude, submit
from tests.support.history import add_slot_on
from tests.support.query_plans import asked_of
from tests.support.review_sending import floor_of, really_review
from tests.support.review_units import add_review_draft, give_unit

pytestmark = pytest.mark.integration


async def _states(db: AsyncSession, run_id: uuid.UUID) -> dict[uuid.UUID, str | None]:
    """Return the state of every slot of the run, as a statement about slots reads it."""
    slot = TaskAnnotationAssignment
    rows = await db.execute(
        select(slot.id, unit_state(slot.id.expression)).where(slot.task_run_id == run_id)
    )
    return {slot_id: state for slot_id, state in rows.tuples()}


async def _six(client: httpx.AsyncClient, db: AsyncSession) -> tuple[RunningTask, uuid.UUID]:
    """Return a run with six slots, each further than the one before, and their reviewer."""
    task = await add_running_task(client, db, kind="official_run", held=6)
    reviewer = task.ready.reviewers[0]
    await add_record(db, task.work, task.slots[1], task.ready.annotators[1])
    for slot in range(2, 6):
        await submit(db, task, slot)
    await give_unit(db, task.slots[3], reviewer)
    floor = await floor_of(db, task)
    await really_review(floor, task.slots[4], reviewer)
    await really_review(floor, task.slots[5], reviewer, times=2, settled=True)
    return task, reviewer


async def test_each_kind_of_record_is_in_one_state(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種紀錄對到一種狀態."""
    task, reviewer = await _six(client, account_db)
    await add_review_draft(account_db, task.slots[3], reviewer)

    with_draft = await _states(account_db, task.work.run_id)
    await account_db.execute(delete(AnnotationReviewDraft))
    await account_db.commit()

    expected = [None, None, "pending", "pending", "disputed", "finalized"]
    assert [with_draft[slot] for slot in task.slots] == expected
    assert await _states(account_db, task.work.run_id) == with_draft


async def test_one_by_one_filtered_and_in_total_are_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 逐一個數起來等於合計."""
    task, _ = await _six(client, account_db)
    slot, run_id = TaskAnnotationAssignment, task.work.run_id

    each = Counter(state for state in (await _states(account_db, run_id)).values() if state)
    listed = Counter(
        row.state
        for row in (
            ReviewUnitRow(*found)
            for found in await account_db.execute(review_units(task.id, run_id))
        )
    )
    filtered = {
        state: len(
            list(
                await account_db.scalars(
                    select(slot.id).where(
                        slot.task_run_id == run_id, unit_state(slot.id.expression) == state
                    )
                )
            )
        )
        for state in ("pending", "disputed", "finalized")
    }
    total = (await ReviewUnitRepository(account_db).state_counts([run_id]))[run_id]

    assert each == listed == {"pending": 2, "disputed": 1, "finalized": 1}
    assert filtered == each
    assert astuple(total) == (2, 1, 1)


@pytest.mark.parametrize(
    ("number", "left"), [(3, (1, 1, 1)), (4, (2, 0, 1)), (5, (2, 1, 0))], ids=str
)
async def test_an_excluded_unit_is_in_no_count(
    client: httpx.AsyncClient, account_db: AsyncSession, number: int, left: tuple[int, int, int]
) -> None:
    """Scenario: 被排除的單位不算進個數: a pending, a disputed and a finalized one.

    The completion check and the reviewer's list leave it out as well.
    """
    db = account_db
    task, reviewer = await _six(client, db)
    run_id = task.work.run_id
    user_id = (await db.get_one(TaskMembership, reviewer)).user_id
    viewer = await ReviewViewerReader(db).viewer(task.id, user_id, reviewer)

    await exclude(db, task, number)

    counts = (await ReviewUnitRepository(db).state_counts([run_id]))[run_id]
    slots = await RunProgressRepository(db).slot_counts(task.id, run_id)
    assert slots is not None
    open_ = await REVIEW_PROGRESS.counts(db, task.id, run_id, slots.submitted)
    assert astuple(counts) == left
    assert counts.total == slots.submitted == 3
    assert (open_.pending_review, open_.disputed) == left[:2]
    # One of the pending units is nobody's.
    assert await ReviewerShareRepository(db).count(viewer, run_id, None) == 2


async def test_several_runs_are_counted_with_one_statement(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 清單與儀表板同源, the counts: each run has its own, one without units zeros."""
    task, _ = await _six(client, account_db)
    other = await add_running_task(client, account_db, held=2)
    await submit(account_db, other, 0)
    runs = [task.work.run_id, other.work.run_id, uuid.uuid4()]
    units = ReviewUnitRepository(account_db)

    with asked_of(migrated_engine.sync_engine) as asked:
        found = await units.state_counts(runs)
        nothing = await units.state_counts([])

    assert [astuple(found[run]) for run in runs] == [(2, 1, 1), (1, 0, 0), (0, 0, 0)]
    assert nothing == {}
    assert len(asked) == 1


async def test_units_are_listed_in_list_order_and_only_when_submitted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 列舉照清單順序而且只有已送出的."""
    db = account_db
    task = await add_running_task(client, db, held=3)
    team = task.ready.annotators
    slots = [
        [first, *[await add_slot_on(db, first, team[number]) for number in (1, 2)]]
        for first in task.slots
    ]
    # Two are drafts, one was never touched; the rest is submitted from the last to the first.
    drafts, untouched = {slots[0][1], slots[1][0]}, slots[2][2]
    for position in reversed(range(9)):
        slot = slots[position // 3][position % 3]
        if slot != untouched:
            status = "saved" if slot in drafts else "submitted"
            await add_record(db, task.work, slot, team[position % 3], status)
    # Whoever holds the slot now is not who submitted it.
    await db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id == slots[0][0])
        .values(assignee_membership_id=team[2])
    )
    await db.commit()

    rows = [
        ReviewUnitRow(*row) for row in await db.execute(review_units(task.id, task.work.run_id))
    ]

    expected = [(0, 0), (0, 2), (1, 1), (1, 2), (2, 0), (2, 1)]
    assert [row.assignment_id for row in rows] == [slots[item][slot] for item, slot in expected]
    assert [(row.list_position - 1, row.slot_no - 1) for row in rows] == expected
    assert rows[0].annotator_membership_id == team[0]
    assert {(row.reviewer_membership_id, row.state, row.reviewed) for row in rows} == {
        (None, "pending", False)
    }


async def test_the_annotators_side_learns_two_facts_and_nothing_else(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 兩個是非之外什麼都沒有."""
    task, reviewer = await _six(client, account_db)
    await add_review_draft(account_db, task.slots[3], reviewer)

    answers = [await review_lock(account_db, slot) for slot in task.slots]

    assert [astuple(answer) for answer in answers] == [
        (False, False),
        (False, False),
        (False, False),
        (False, False),
        (True, False),
        (True, True),
    ]
    assert set(ReviewLock.__slots__) == {"reviewed", "finalized"}


async def test_who_joined_again_still_counts_as_having_reviewed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 重新加入的人仍算審過."""
    db = account_db
    task, reviewer = await _six(client, db)
    user_id = (await db.get_one(TaskMembership, reviewer)).user_id
    await db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == reviewer)
        .values(membership_status="removed")
    )
    await db.commit()
    again = await add_membership(db, task_id=task.id, user_id=user_id, task_role="reviewer")

    unit = await find_unit(db, task.id, task.slots[4])

    viewer = await ReviewViewerReader(db).viewer(task.id, user_id, again.id)
    standings = await dispute_standings(db, viewer, task.slots)
    assert [slot for slot in task.slots if slot in standings and standings[slot].reviewed] == [
        task.slots[4],
        task.slots[5],
    ]
    assert unit is not None
    assert unit.reviewer_membership_id == reviewer != again.id
    assert await find_unit(db, task.id, task.slots[0]) is None
    assert await find_unit(db, uuid.uuid4(), task.slots[4]) is None
