"""Counting what is left of one run (spec task-lifecycle "任一條件沒滿足就維持試標中", "讀不到的數字
不當成零"; system-design §五種數字).

The slots, the records, the exclusions and the review units are real rows; ``test_review_progress``
has what the units leave open.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import event, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskMembership
from app.modules.task.repository import AnnotationWorkRepository
from app.modules.task.run_progress import ReviewCounts, RunProgress
from app.modules.task.service import RunProgressReader
from tests.support.annotation_work import add_record
from tests.support.closing import (
    FixedReviews,
    add_running_task,
    exclude,
    submit,
)
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration


async def test_every_slot_is_counted_once_in_the_order_of_the_spec(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Excluded, then submitted, then unassigned, then not submitted (spec 03-03 第 11 條)."""
    task = await add_running_task(client, account_db, held=5, unassigned=3)
    await submit(account_db, task, 0)
    await submit(account_db, task, 1)
    annotators = task.ready.annotators
    await add_record(account_db, task.work, task.slots[2], annotators[2], status="saved")
    await add_record(account_db, task.work, task.slots[3], annotators[0], status="abandoned")
    await exclude(account_db, task, 1)
    await exclude(account_db, task, 5)

    reader = RunProgressReader(account_db, reviews=FixedReviews())
    progress = await reader.read(task.id, task.work.run_id)

    assert progress == RunProgress(
        unassigned=2, unsubmitted=3, submitted=1, pending_review=0, disputed=0, exceptions=0
    )


async def test_the_work_a_disabled_member_submitted_still_counts(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task = await add_running_task(client, account_db, held=1)
    await submit(account_db, task, 0)
    await account_db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == task.ready.annotators[0])
        .values(membership_status="disabled")
    )
    await account_db.commit()

    progress = await RunProgressReader(account_db).read(task.id, task.work.run_id)

    assert progress is not None
    assert (progress.submitted, progress.unsubmitted, progress.unassigned) == (1, 0, 0)


async def test_only_the_run_asked_for_is_counted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """R2 does not see R1, and the official run does not add the dry run's work."""
    task = await add_running_task(client, account_db, held=2, unassigned=1)
    second = await add_trial_round(account_db, task.id, holders=[None] * 4)
    official = await add_running_task(client, account_db, kind="official_run", held=2)
    await submit(account_db, official, 0)
    reader = RunProgressReader(account_db, reviews=FixedReviews())

    first, later, last = [
        await reader.read(task_id, run_id)
        for task_id, run_id in (
            (task.id, task.work.run_id),
            (task.id, second.run_id),
            (official.id, official.work.run_id),
        )
    ]

    assert first == RunProgress(1, 2, 0, 0, 0, 0)
    assert later == RunProgress(4, 0, 0, 0, 0, 0)
    assert last == RunProgress(0, 1, 1, 0, 0, 0)


async def test_a_run_that_cannot_be_counted_is_unknown(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有任何作業不等於完成 (the numbers): no run, or a run without work."""
    task = await add_running_task(client, account_db)
    reader = RunProgressReader(account_db)

    assert await reader.read(task.id, None) is None
    assert await reader.read(task.id, uuid.uuid4()) is None
    assert await reader.read(task.id, task.work.run_id) is None


async def test_the_run_of_another_task_is_none_of_this_one(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The run is there and has work: it is still nothing this task could be told of."""
    task = await add_running_task(client, account_db, held=1)
    other = await add_running_task(client, account_db, held=2)
    await submit(account_db, other, 0)
    reader = RunProgressReader(account_db)

    assert await reader.read(task.id, other.work.run_id) is None
    assert await reader.read(other.id, other.work.run_id) is not None


async def test_the_slots_are_one_statement_read_before_the_reviews(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """The other way round, a submission between the two would end a round too early."""
    task = await add_running_task(client, account_db, held=30, unassigned=5)
    await submit(account_db, task, 0)
    seen: list[str] = []

    class RecordingReviews(FixedReviews):
        async def counts(self, *asked: Any) -> ReviewCounts:
            seen.append(f"reviews of {asked[3]}")
            return ReviewCounts(pending_review=0, disputed=1, exceptions=2)

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if "task_annotation_assignment" in statement:
            seen.append("slots")

    event.listen(migrated_engine.sync_engine, "before_cursor_execute", record)
    try:
        reader = RunProgressReader(account_db, reviews=RecordingReviews())
        progress = await reader.read(task.id, task.work.run_id)
    finally:
        event.remove(migrated_engine.sync_engine, "before_cursor_execute", record)

    assert seen == ["slots", "reviews of 1"]
    assert progress == RunProgress(5, 29, 1, 0, 1, 2)


async def test_excluded_work_is_not_open_work_of_its_member(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task = await add_running_task(client, account_db, held=4)
    await exclude(account_db, task, 0)
    first = task.ready.annotators[0]

    counts = await AnnotationWorkRepository(account_db).open_annotation_counts(task.id, [first])

    assert counts == {first: 1}
