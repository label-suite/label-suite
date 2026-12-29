"""Closing actions for tests: a run with work in it, and what every closing action must hold to.

No arbitration or exclusion has an endpoint yet, and these tests are not about reviews. So
``add_running_task`` writes a task in the middle of a run, ``submit`` and ``exclude`` write what the
annotators and #1258 will, and ``FixedReviews`` gives the review numbers. ``Closer`` does a closing
action through the real ``ClosingActionRunner``, with excluding a slot as its write.

For the changes that add closing actions: whatever answers ``REVIEW_PROGRESS`` has to pass
``assert_review_counts_hold``. Every closing action, sent through its real
endpoint, has to pass ``assert_two_last_actions_complete_once``, and one that answers a repeat
with its first result ``assert_last_action_replays`` as well.

Every write goes through the ORM and is committed. The answers are made up and hold no
ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Awaitable, Callable, Coroutine
from dataclasses import dataclass, replace
from typing import Any

import httpx
from celery import Celery
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.permissions import TaskRole
from app.modules.task.closing import ClosingAction, LockedRun, Replayed
from app.modules.task.errors import TaskLifecycleStateChangedError
from app.modules.task.models import (
    AnnotationRecord,
    Submission,
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskMembership,
    TaskRun,
    TaskTrialRound,
)
from app.modules.task.repository import (
    ReviewUnitState,
    RunProgressRepository,
    unit_state,
)
from app.modules.task.run_progress import ReviewCounts
from app.modules.task.service import ClosingActionRunner, ReviewProgressReader
from app.modules.task.statuses import TaskStatus
from app.modules.task.work_states import RunType
from tests.support.annotation_work import WHEN, WorkRun, add_record
from tests.support.publications import ReadyTask, add_ready_task, status_records
from tests.support.task_lock import held_task, start_waiting, touch
from tests.support.trial_rounds import add_official_run, add_trial_round

__all__ = [
    "Closer",
    "FixedReviews",
    "RunState",
    "RunningTask",
    "add_running_task",
    "assert_last_action_replays",
    "assert_review_counts_hold",
    "assert_two_last_actions_complete_once",
    "exclude",
    "exclusion_of",
    "run_state",
    "submit",
]

NO_REVIEWS_LEFT = ReviewCounts(pending_review=0, disputed=0, exceptions=0)


@dataclass
class FixedReviews:
    """A review source that answers with the counts a test sets."""

    left: ReviewCounts = NO_REVIEWS_LEFT

    def unit_state(self, assignment_id: ColumnElement[uuid.UUID]) -> ColumnElement[ReviewUnitState]:
        """Return the state as the stored units have it; only the counts are fixed."""
        return unit_state(assignment_id)

    async def counts(
        self, _db: AsyncSession, _task_id: uuid.UUID, _run_id: uuid.UUID, _submitted: int
    ) -> ReviewCounts:
        """Return the counts set last."""
        return self.left

    def set(self, **left: int) -> None:
        """Answer with these counts from now on; the ones left out are 0."""
        self.left = replace(NO_REVIEWS_LEFT, **left)


@dataclass(frozen=True)
class RunningTask:
    """A task with a run in progress.

    Attributes:
        ready: The task with its signed-in leader and its team.
        kind: The stage in progress.
        round_id: The latest trial round.
        work: The run in progress.
        slots: Its slots, in the order they were asked for.
    """

    ready: ReadyTask
    kind: RunType
    round_id: uuid.UUID
    work: WorkRun
    slots: tuple[uuid.UUID, ...]

    @property
    def id(self) -> uuid.UUID:
        """The task."""
        return self.ready.id


async def add_running_task(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *,
    kind: RunType = "dry_run",
    held: int = 0,
    unassigned: int = 0,
    outputs: tuple[str, ...] = ("single_label",),
    iaa_status: str = "done",
) -> RunningTask:
    """Write a task in the middle of a dry-run round or of its official run.

    Args:
        client: The test client of the app.
        db: The test session; every write is committed.
        kind: The stage in progress; the official run follows an ended round.
        held: Slots the team's annotators hold in turn; the first ones of ``slots``.
        unassigned: Slots nobody holds.
        outputs: The output types.
        iaa_status: The ended round's computation status, for the official run.
    """
    status: TaskStatus = "dry_run_in_progress" if kind == "dry_run" else "official_run_in_progress"
    ready = await add_ready_task(client, db, status=status, outputs=outputs)
    team = ready.annotators
    holders = [*(team[n % len(team)] for n in range(held)), *([None] * unassigned)]
    if kind == "dry_run":
        row = await add_trial_round(db, ready.id, holders=holders)
        round_id = row.round_id
    else:
        trial = await add_trial_round(db, ready.id, ended=True, iaa_status=iaa_status)
        round_id = trial.round_id
        row = await add_official_run(db, ready.id, holders=holders, round_id=round_id)
    return RunningTask(
        ready, kind, round_id, WorkRun(ready.id, row.cycle_id, row.run_id), row.slots
    )


async def submit(db: AsyncSession, running: RunningTask, slot: int) -> uuid.UUID:
    """Submit the annotation of one held slot; return the record."""
    holder = running.ready.annotators[slot % len(running.ready.annotators)]
    return await add_record(db, running.work, running.slots[slot], holder, status="submitted")


async def exclude(db: AsyncSession, running: RunningTask, slot: int) -> None:
    """Exclude one slot the way #1258 will, and commit."""
    db.add(await exclusion_of(db, running.slots[slot]))
    await db.commit()


async def exclusion_of(db: AsyncSession, slot_id: uuid.UUID) -> TaskAnnotationExclusion:
    """Return the exclusion of a slot by whoever published its run, not added yet."""
    excluded_by = await db.scalar(
        select(TaskRun.created_by_user_id)
        .join(TaskAnnotationAssignment, TaskAnnotationAssignment.task_run_id == TaskRun.id)
        .where(TaskAnnotationAssignment.id == slot_id)
    )
    assert excluded_by is not None
    return TaskAnnotationExclusion(
        id=uuid.uuid4(),
        assignment_id=slot_id,
        excluded_by_user_id=excluded_by,
        excluded_at=WHEN,
        reason="測試用的排除原因",
    )


async def assert_review_counts_hold(
    reviews: ReviewProgressReader,
    db: AsyncSession,
    task_id: uuid.UUID,
    run_id: uuid.UUID,
    *,
    open_dispute: bool = False,
) -> ReviewCounts:
    """Assert what every review source must hold to while nobody submits; return its counts.

    Only submitted units that were not excluded are counted, each at most once, so the
    pending and the disputed ones are never more than the submitted ones. With
    ``open_dispute`` the test has left a dispute unsettled: then the two are never both 0,
    or a round would end with it.
    """
    slots = await RunProgressRepository(db).slot_counts(task_id, run_id)
    assert slots is not None
    left = await reviews.counts(db, task_id, run_id, slots.submitted)
    assert min(left.pending_review, left.disputed, left.exceptions) >= 0
    assert left.pending_review + left.disputed <= slots.submitted
    if open_dispute:
        assert left.pending_review + left.disputed > 0
    return left


@dataclass(frozen=True)
class RunState:
    """What a closing action can change, as committed now.

    Attributes:
        status: The task's status.
        updated_at: The task's last change.
        ended_at: When the latest trial round ended.
        iaa_status: Its stored computation status.
        records: The reason codes of the task's status changes, oldest first.
        jobs: The memberships that triggered a computation, one per job.
        exclusions: How many slots were excluded.
        submitted: How many annotations were submitted.
    """

    status: str
    updated_at: Any
    ended_at: Any
    iaa_status: str
    records: tuple[str, ...]
    jobs: tuple[uuid.UUID, ...]
    exclusions: int
    submitted: int


async def run_state(db: AsyncSession, running: RunningTask) -> RunState:
    """Read the task, its latest round and everything a closing action writes."""
    records = await status_records(db, running.id)
    status, updated_at = (
        await db.execute(select(Task.status, Task.updated_at).where(Task.id == running.id))
    ).one()
    ended_at, iaa_status = (
        await db.execute(
            select(TaskTrialRound.completed_at, TaskTrialRound.iaa_computation_status).where(
                TaskTrialRound.id == running.round_id
            )
        )
    ).one()
    jobs = await db.scalars(
        select(Submission.submitted_by_membership_id).where(Submission.task_id == running.id)
    )
    slots = select(TaskAnnotationAssignment.id).where(
        TaskAnnotationAssignment.task_id == running.id
    )
    state = RunState(
        status=status,
        updated_at=updated_at,
        ended_at=ended_at,
        iaa_status=iaa_status,
        records=tuple(record.payload_summary["details"]["reason_code"] for record in records),
        jobs=tuple(jobs),
        exclusions=await db.scalar(
            select(func.count())
            .select_from(TaskAnnotationExclusion)
            .where(TaskAnnotationExclusion.assignment_id.in_(slots))
        )
        or 0,
        submitted=await db.scalar(
            select(func.count())
            .select_from(AnnotationRecord)
            .where(AnnotationRecord.task_id == running.id, AnnotationRecord.status == "submitted")
        )
        or 0,
    )
    await db.rollback()
    return state


@dataclass(frozen=True)
class Closer:
    """A member of the task doing closing actions, each on a connection of its own.

    Attributes:
        engine: An engine on the test database.
        celery_app: The app the computation is sent through.
        running: The task.
        principal: The account.
        role: The task role it acts in.
        membership_id: Its membership in that role.
        reviews: The review numbers the completion check reads.
    """

    engine: AsyncEngine
    celery_app: Celery
    running: RunningTask
    principal: Principal
    role: TaskRole
    membership_id: uuid.UUID
    reviews: ReviewProgressReader

    @classmethod
    async def of(
        cls,
        engine: AsyncEngine,
        celery_app: Celery,
        running: RunningTask,
        role: TaskRole = "project_leader",
        *,
        nth: int = 0,
        reviews: ReviewProgressReader | None = None,
    ) -> "Closer":
        """Return the task's ``nth`` member of ``role``; no review is left unless given."""
        async with async_sessionmaker(engine)() as db:
            membership_id, user_id = (
                await db.execute(
                    select(TaskMembership.id, TaskMembership.user_id)
                    .where(TaskMembership.task_id == running.id, TaskMembership.task_role == role)
                    .order_by(TaskMembership.created_at, TaskMembership.id)
                    .offset(nth)
                    .limit(1)
                )
            ).one()
        principal = Principal(user_id=user_id, session_id=uuid.uuid4(), role="user")
        return cls(
            engine, celery_app, running, principal, role, membership_id, reviews or FixedReviews()
        )

    def action(self, run_id: uuid.UUID | None = None) -> ClosingAction:
        """Return this member's action in the task's run, or in ``run_id``."""
        return ClosingAction(
            task_id=self.running.id,
            run_id=run_id or self.running.work.run_id,
            principal=self.principal,
            task_role=self.role,
            stale=TaskLifecycleStateChangedError,
        )

    async def run[T](
        self,
        write: Callable[[AsyncSession, LockedRun], Awaitable[T]],
        *,
        run_id: uuid.UUID | None = None,
        replay: Callable[[AsyncSession, uuid.UUID], Awaitable[Replayed[T] | None]] | None = None,
    ) -> T:
        """Do ``write`` as a closing action over a session of its own."""
        async with async_sessionmaker(self.engine, expire_on_commit=False)() as db:
            runner = ClosingActionRunner(db, self.celery_app, reviews=self.reviews)

            async def on_session(locked: LockedRun) -> T:
                return await write(db, locked)

            async def look(membership_id: uuid.UUID) -> Replayed[T] | None:
                assert replay is not None
                return await replay(db, membership_id)

            return await runner.run(
                self.action(run_id), on_session, replay=None if replay is None else look
            )

    async def exclude(
        self, slot: int, *, run_id: uuid.UUID | None = None, replays: bool = False
    ) -> uuid.UUID:
        """Exclude a slot as a closing action; return the exclusion.

        With ``replays`` a slot that was already excluded answers with that exclusion, as an
        action with that rule does.
        """
        slot_id = self.running.slots[slot]

        async def write(db: AsyncSession, _locked: LockedRun) -> uuid.UUID:
            exclusion = await exclusion_of(db, slot_id)
            db.add(exclusion)
            await db.flush()
            return exclusion.id

        async def earlier(
            db: AsyncSession, _membership_id: uuid.UUID
        ) -> Replayed[uuid.UUID] | None:
            found = await db.scalar(
                select(TaskAnnotationExclusion.id).where(
                    TaskAnnotationExclusion.assignment_id == slot_id
                )
            )
            return None if found is None else Replayed(found)

        return await self.run(write, run_id=run_id, replay=earlier if replays else None)


async def assert_two_last_actions_complete_once[A, B](
    engine: AsyncEngine,
    db: AsyncSession,
    running: RunningTask,
    first: Coroutine[Any, Any, A],
    second: Coroutine[Any, Any, B],
) -> tuple[A, B]:
    """Do the last two closing actions of a dry-run round at once; the round ends exactly once.

    Another transaction holds the task until both stand at its lock, so neither can have looked
    at the round before the other wrote.

    Args:
        engine: An engine on the test database.
        db: The test session.
        running: A dry run in which exactly these two actions are left.
        first: One action, not started; through its real endpoint where there is one.
        second: The other one.

    Returns:
        What the two answered; the caller asserts that both succeeded.
    """
    async with held_task(engine, touch(running.id)):
        one = await start_waiting(engine, first)
        other = await start_waiting(engine, second)
    answers = (await one, await other)

    state = await run_state(db, running)
    assert state.status == "waiting_iaa_confirmation"
    assert state.ended_at is not None
    assert state.records.count("trial_round_completed") == 1
    assert len(state.jobs) == 1
    return answers


async def assert_last_action_replays[T](
    db: AsyncSession,
    running: RunningTask,
    send: Callable[[], Awaitable[T]],
    *,
    ended: Callable[[], Awaitable[None]] | None = None,
) -> T:
    """Do the last closing action, then send it again: the same answer, and nothing written.

    Args:
        db: The test session.
        running: A run in which exactly this action is left.
        send: Sends the action; its answers are compared, so leave out what differs by nature.
        ended: Ends the run after the first send, for an official run, which does not end by
            itself.

    Returns:
        The answer both sends got.
    """
    answer = await send()
    if ended is not None:
        await ended()
    before = await run_state(db, running)
    assert before.status in ("waiting_iaa_confirmation", "completed")

    assert await send() == answer

    assert await run_state(db, running) == before
    return answer
