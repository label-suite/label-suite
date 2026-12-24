"""Closing actions that overlap with each other, with a member change and with a submission (spec
task-lifecycle "同時做完最後兩筆恰好完成一次", "任一條件沒滿足就維持試標中"; system-design §並行).

Every overlap is made of real connections. ``held_task`` or a paused write holds the task's lock
and ``start_waiting`` sees the other side at it. Submitting takes no lock on the task
(submission-tables SD-2, D6), so its overlaps need a second writer and run on PostgreSQL only;
SQLite has one writer at a time.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable, Iterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy import event, func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.authz import PermissionDeniedError
from app.core.celery_app import LabelSuiteCelery
from app.core.errors import NotFoundError
from app.modules.task.closing import LockedRun
from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskMembership,
)
from app.modules.task.repository import TaskMemberWriteRepository
from app.modules.task.run_progress import ReviewCounts, trial_conditions
from app.modules.task.service import RunProgressReader
from tests.conftest import TEST_DATABASE_URL, make_test_database_settings
from tests.support.annotation_work import WHEN
from tests.support.closing import (
    Closer,
    FixedReviews,
    RunningTask,
    add_running_task,
    assert_two_last_actions_complete_once,
    exclusion_of,
    run_state,
    submit,
)
from tests.support.iaa import worker_app
from tests.support.mail import PublishSpy
from tests.support.review_units import pending_unit
from tests.support.task_lock import WAIT_SECONDS, held_task, start_waiting, touch
from tests.support.task_members import json_request, status_path

pytestmark = pytest.mark.integration


def two_writers[F: Callable[..., Awaitable[None]]](test: F) -> F:
    """Run the test on PostgreSQL only: it needs two transactions that both write."""
    needed = pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs PostgreSQL")
    marked: F = pytest.mark.postgres(needed(test))
    return marked


@pytest.fixture
def celery_app(
    tmp_path: Path, audit_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> Iterator[LabelSuiteCelery]:
    PublishSpy().install(monkeypatch)
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _excluded(db: AsyncSession) -> int:
    await db.rollback()
    return await db.scalar(select(func.count()).select_from(TaskAnnotationExclusion)) or 0


async def test_two_reviewers_finishing_together_end_the_round_once(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 兩位審核員同時做完最後兩筆."""
    task = await add_running_task(audit_client, audit_db, unassigned=2)
    one, other = [
        await Closer.of(migrated_engine, celery_app, task, "reviewer", nth=n) for n in (0, 1)
    ]
    assert one.membership_id != other.membership_id

    await assert_two_last_actions_complete_once(
        migrated_engine, audit_db, task, one.exclude(0), other.exclude(1)
    )

    state = await run_state(audit_db, task)
    assert state.exclusions == 2
    # The database decides who gets the lock last; that one triggered the computation.
    assert state.jobs in ((one.membership_id,), (other.membership_id,))


@two_writers
async def test_checking_before_the_lock_would_leave_the_round_open(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
) -> None:
    """The wrong order, to show the rule is needed: both write and look before they lock."""
    task = await add_running_task(audit_client, audit_db, unassigned=2)
    both_looked = asyncio.Barrier(2)

    async def write_look_lock(slot: int) -> bool:
        async with async_sessionmaker(migrated_engine)() as db:
            db.add(await exclusion_of(db, task.slots[slot]))
            await db.flush()
            progress = await RunProgressReader(db, reviews=FixedReviews()).read(
                task.id, task.work.run_id
            )
            await both_looked.wait()
            await TaskMemberWriteRepository(db).lock_task(task.id, None, WHEN)
            await db.commit()
            return all(condition.met for condition in trial_conditions(progress))

    done = await asyncio.wait_for(
        asyncio.gather(write_look_lock(0), write_look_lock(1)), WAIT_SECONDS
    )

    assert done == [False, False]
    state = await run_state(audit_db, task)
    assert (state.status, state.exclusions, state.jobs) == ("dry_run_in_progress", 2, ())


@pytest.mark.parametrize("change", ["disabled", "removed"])
async def test_a_reviewer_disabled_while_waiting_closes_nothing(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    change: str,
) -> None:
    """Scenario: 等待期間被停用的審核員."""
    task = await add_running_task(audit_client, audit_db, unassigned=1)
    reviewer = await Closer.of(migrated_engine, celery_app, task, "reviewer")
    leaving = (
        update(TaskMembership)
        .where(TaskMembership.id == reviewer.membership_id)
        .values(membership_status=change)
    )

    async with held_task(migrated_engine, touch(task.id), leaving):
        closing = await start_waiting(migrated_engine, reviewer.exclude(0))
    with pytest.raises(NotFoundError):
        await closing

    state = await run_state(audit_db, task)
    assert (state.status, state.exclusions, state.records) == ("dry_run_in_progress", 0, ())


async def test_another_role_does_not_replace_the_one_that_was_lost(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    task = await add_running_task(audit_client, audit_db, unassigned=1)
    reviewer = await Closer.of(migrated_engine, celery_app, task, "reviewer")
    audit_db.add(
        TaskMembership(
            id=uuid.uuid4(),
            task_id=task.id,
            user_id=reviewer.principal.user_id,
            task_role="annotator",
            membership_status="active",
        )
    )
    await audit_db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == reviewer.membership_id)
        .values(membership_status="disabled")
    )
    await audit_db.commit()

    with pytest.raises(PermissionDeniedError):
        await reviewer.exclude(0)

    assert await _excluded(audit_db) == 0


async def _paused_exclusion(
    closer: Closer, slot: int, reached: asyncio.Event, go_on: asyncio.Event
) -> None:
    """Exclude a slot, stopping inside the write with the task locked."""

    async def write(db: AsyncSession, _locked: LockedRun) -> None:
        db.add(await exclusion_of(db, closer.running.slots[slot]))
        await db.flush()
        reached.set()
        await go_on.wait()

    await closer.run(write)


async def test_disabling_an_annotator_first_leaves_the_round_open(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """The released slot is unassigned, so the last exclusion does not end the round."""
    task = await add_running_task(audit_client, audit_db, held=1, unassigned=1)
    leader = await Closer.of(migrated_engine, celery_app, task)
    path = status_path(task.id, task.ready.annotators[0])

    disabled = await json_request(task.ready.leader, "PUT", path, {"status": "disabled"})
    await leader.exclude(1)

    assert disabled.status_code == 200, disabled.text
    assert (await run_state(audit_db, task)).status == "dry_run_in_progress"
    progress = await RunProgressReader(audit_db).read(task.id, task.work.run_id)
    assert progress is not None
    assert (progress.unassigned, progress.unsubmitted) == (1, 0)


async def test_disabling_a_member_waits_for_the_round_to_end(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """The closing action comes first: the round ends and the submitted slot keeps its holder."""
    task = await add_running_task(audit_client, audit_db, held=1, unassigned=1)
    await submit(audit_db, task, 0)
    leader = await Closer.of(migrated_engine, celery_app, task)
    annotator = task.ready.annotators[0]
    reached, go_on = asyncio.Event(), asyncio.Event()

    closing = asyncio.create_task(_paused_exclusion(leader, 1, reached, go_on))
    await asyncio.wait_for(reached.wait(), WAIT_SECONDS)
    disabling = await start_waiting(
        migrated_engine,
        json_request(
            task.ready.leader, "PUT", status_path(task.id, annotator), {"status": "disabled"}
        ),
    )
    go_on.set()
    await closing
    response = await disabling

    assert response.status_code == 200, response.text
    assert (await run_state(audit_db, task)).status == "waiting_iaa_confirmation"
    holder = await audit_db.scalar(
        select(TaskAnnotationAssignment.assignee_membership_id).where(
            TaskAnnotationAssignment.id == task.slots[0]
        )
    )
    assert holder == annotator


async def _submission(db: AsyncSession, task: RunningTask, slot: int) -> None:
    """Submit the way #772 fixed it: the own membership, then the slot, then the record.

    The task is never locked. Nothing is committed.
    """
    annotator = task.ready.annotators[slot % len(task.ready.annotators)]
    await db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == annotator, TaskMembership.membership_status == "active")
        .values(last_activity_at=WHEN)
    )
    await db.execute(
        select(TaskAnnotationAssignment.id)
        .where(TaskAnnotationAssignment.id == task.slots[slot])
        .with_for_update()
    )
    await db.execute(
        insert(AnnotationRecord).values(
            id=uuid.uuid4(),
            task_id=task.id,
            run_id=task.work.run_id,
            assignment_id=task.slots[slot],
            author_membership_id=annotator,
            answer_payload={"outputs": [{"value": "final"}]},
            version=1,
            status="submitted",
            saved_at=WHEN,
            submitted_at=WHEN,
        )
    )
    db.add(pending_unit(await db.get_one(TaskAnnotationAssignment, task.slots[slot])))
    await db.flush()


@two_writers
@pytest.mark.parametrize("submission_first", [True, False])
async def test_a_submission_and_a_closing_action_never_wait_for_each_other(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    submission_first: bool,
) -> None:
    """Whoever is first holds its locks open while the other one runs to its end."""
    task = await add_running_task(audit_client, audit_db, held=1, unassigned=1)
    leader = await Closer.of(migrated_engine, celery_app, task)

    async with async_sessionmaker(migrated_engine)() as annotator, asyncio.timeout(WAIT_SECONDS):
        if submission_first:
            await _submission(annotator, task, 0)
            await leader.exclude(1)
            await annotator.commit()
        else:
            reached, go_on = asyncio.Event(), asyncio.Event()
            closing = asyncio.create_task(_paused_exclusion(leader, 1, reached, go_on))
            await reached.wait()
            await _submission(annotator, task, 0)
            await annotator.commit()
            go_on.set()
            await closing

    state = await run_state(audit_db, task)
    assert (state.submitted, state.exclusions) == (1, 1)
    if submission_first:
        # The check saw one slot not submitted; the unit it left ends the round when reviewed.
        assert (state.status, state.jobs) == ("dry_run_in_progress", ())


class ReviewsWithASubmissionBetween(FixedReviews):
    """Counts the reviews still open, with the last submission committed between two reads.

    The submission lands after whichever of the two reads comes first, the slots or the
    reviews, so the order the reader uses is what decides the outcome.
    """

    def __init__(self, engine: AsyncEngine, submit_last: Callable[[], Awaitable[None]]) -> None:
        self._engine = engine
        self._submit_last = submit_last
        self.final = 0
        self.slots_read = False

    async def counts(
        self, db: AsyncSession, _task_id: uuid.UUID, run_id: uuid.UUID, _submitted: int
    ) -> ReviewCounts:
        """Return the submitted units that are not final, as a real source would read them."""
        if self.slots_read:
            await self._submit_last()
        pending = await self._pending(db, run_id)
        if not self.slots_read:
            await self._submit_last()
        return ReviewCounts(pending_review=pending, disputed=0, exceptions=0)

    async def _pending(self, db: AsyncSession, run_id: uuid.UUID) -> int:
        submitted = await db.scalar(
            select(func.count())
            .select_from(AnnotationRecord)
            .where(AnnotationRecord.run_id == run_id, AnnotationRecord.status == "submitted")
        )
        return (submitted or 0) - self.final


@two_writers
async def test_a_submission_during_the_check_does_not_end_the_round(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 檢查進行中有人提交最後一筆. Reading the reviews first turns this red."""
    task = await add_running_task(audit_client, audit_db, held=2)
    await submit(audit_db, task, 0)

    async def submit_last() -> None:
        async with async_sessionmaker(migrated_engine)() as annotator:
            await _submission(annotator, task, 1)
            await annotator.commit()

    reviews = ReviewsWithASubmissionBetween(migrated_engine, submit_last)
    reviewer = await Closer.of(migrated_engine, celery_app, task, "reviewer", reviews=reviews)

    def watch(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        if "slot_state" in statement:
            reviews.slots_read = True

    async def finish_the_first(_db: AsyncSession, _locked: LockedRun) -> None:
        reviews.final = 1

    event.listen(migrated_engine.sync_engine, "before_cursor_execute", watch)
    try:
        await reviewer.run(finish_the_first)
    finally:
        event.remove(migrated_engine.sync_engine, "before_cursor_execute", watch)

    state = await run_state(audit_db, task)
    assert (state.status, state.submitted, state.jobs) == ("dry_run_in_progress", 2, ())

    last = await Closer.of(migrated_engine, celery_app, task, "reviewer")

    async def finish_the_second(_db: AsyncSession, _locked: LockedRun) -> None:
        """The review of the last unit; nothing is left after it."""

    await last.run(finish_the_second)
    assert (await run_state(audit_db, task)).status == "waiting_iaa_confirmation"
