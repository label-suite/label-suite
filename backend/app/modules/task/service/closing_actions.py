"""Running a closing action together with the check it can trigger (system-design L1).

``ClosingActionRunner.run`` is the only way to do something that can be the last thing a run
waits for. It owns the transaction and the order is fixed here, so no caller can get it wrong:
lock the task, look again at the caller's role, look for a repeat, compare the run, let the
caller write, check the round, commit, and only then hand the computation over. Every step is
a new statement, so on PostgreSQL each sees what was committed while the lock was awaited:
two people finishing the last two pieces see each other, and the round ends exactly once.

The lock leaves the task's ``updated_at`` alone; only the end of a round moves it. An annotator's
task cards stand in its order and would tell when somebody sent a review.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Annotated

from celery import Celery
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock, utc_now
from app.core.db import get_db, is_write_conflict
from app.core.errors import NotFoundError
from app.modules.task.closing import ClosingAction, LockedRun, Replayed
from app.modules.task.iaa_calculation import exc_type_name
from app.modules.task.repository import (
    TaskMembershipRepository,
    TaskMemberWriteRepository,
    TaskRepository,
    TrialRoundRepository,
)
from app.modules.task.service.iaa_schedule import IaaScheduleService
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.refusal import explain_refusal
from app.modules.task.service.round_completion import (
    CompletedRound,
    RoundCompletion,
    RunStateError,
    after_round_completed,
)
from app.modules.task.service.run_progress_reader import ReviewProgressReader, running_run
from app.modules.task.statuses import TASK_STATUSES, as_task_status

__all__ = ["ClosingActionRunner", "get_closing_action_runner"]

_log = logging.getLogger("app.modules.task.lifecycle")


class ClosingActionRunner:
    """Runs one closing action of a request and owns its transaction.

    Args:
        db: The request's session; written and committed.
        celery_app: The app the round's agreement is computed through.
        clock: The time of the action; read once.
        reviews: Where the review numbers come from; ``REVIEW_PROGRESS`` when omitted. Only
            tests pass one.
    """

    def __init__(
        self,
        db: AsyncSession,
        celery_app: Celery,
        *,
        clock: Clock = utc_now,
        reviews: ReviewProgressReader | None = None,
    ) -> None:
        self._db = db
        self._clock = clock
        self._schedule = IaaScheduleService(db, celery_app, clock=clock)
        self._completion = RoundCompletion(db, self._schedule, reviews=reviews)
        self._locks = TaskMemberWriteRepository(db)
        self._members = TaskMembershipRepository(db)
        self._tasks = TaskRepository(db)
        self._rounds = TrialRoundRepository(db)

    async def run[T](
        self,
        action: ClosingAction,
        write: Callable[[LockedRun], Awaitable[T]],
        *,
        replay: Callable[[uuid.UUID], Awaitable[Replayed[T] | None]] | None = None,
    ) -> T:
        """Do ``write`` and, when nothing is left of a dry-run round, end the round with it.

        Both are committed together or not at all. What the caller gets back is ``write``'s
        value and never says whether the round ended.

        Args:
            action: Who does it, in which run.
            write: Stores the action's result through this request's session. It must not
                commit, roll back or make a network call, and gets the only ``LockedRun``.
            replay: For an action that answers a repeat with its first result: given the
                caller's membership, returns that result when the action was already done and
                ``None`` when not. Read-only. It is asked before the run is compared, because
                the action that ended the round left no run in progress to compare with; an
                action with that rule must pass one. It may raise the action's own conflict
                when the same action comes back with other content.

        Returns:
            What ``write`` returned, or what ``replay`` found; then nothing was written.

        Raises:
            NotFoundError: The task is gone or archived, or the caller has no role left in it.
            PermissionDeniedError: The caller no longer holds ``action.task_role``.
            AppError: ``action.stale`` when the run is not in progress any more or the database
                gave up on a concurrent write.
            RunStateError: The numbers of the run cannot be read, or ``write`` ended the
                transaction itself; a server fault.
            Exception: Whatever ``write`` or ``replay`` raises, unchanged, after a rollback.
                When the commit itself failed the outcome is unknown.
        """
        try:
            value, completed = await self._run(action, write, replay)
        except BaseException as exc:
            await self._db.rollback()
            if is_write_conflict(exc):
                raise action.stale from None
            raise
        if completed is not None:
            await self._after(completed)
        return value

    async def _run[T](
        self,
        action: ClosingAction,
        write: Callable[[LockedRun], Awaitable[T]],
        replay: Callable[[uuid.UUID], Awaitable[Replayed[T] | None]] | None,
    ) -> tuple[T, CompletedRound | None]:
        now = self._clock()
        if not await self._locks.hold_task(action.task_id):
            raise NotFoundError
        membership_id = await self._membership(action)
        if replay is not None:
            earlier = await replay(membership_id)
            if earlier is not None:
                await self._db.rollback()
                return earlier.value, None

        locked = await self._locked_run(action, membership_id, now)
        value = await self._write(write, locked)
        completed = None
        if locked.run_type == "dry_run":
            completed = await self._completion.complete_if_ready(locked)
        await self._db.commit()
        return value, completed

    async def _membership(self, action: ClosingAction) -> uuid.UUID:
        """Return the caller's membership in the acting role, read under the lock."""
        user_id = action.principal.user_id
        found = await self._members.active_id(action.task_id, user_id, action.task_role)
        if found is not None:
            return found
        await explain_refusal(
            self._db,
            TaskRoleReader(),
            action.principal,
            action.task_id,
            allowed=TASK_STATUSES,
            refusal=action.stale,
            stale=action.stale,
            role=action.task_role,
        )

    async def _locked_run(
        self, action: ClosingAction, membership_id: uuid.UUID, now: datetime
    ) -> LockedRun:
        """Return the run in progress when it is the one the action is for."""
        task = await self._tasks.find_detail(action.task_id)
        if task is None:
            raise NotFoundError
        cycle = await self._rounds.current_cycle(action.task_id)
        running = running_run(as_task_status(task.status), cycle)
        if running is None or running.id != action.run_id:
            raise action.stale
        return LockedRun(
            task_id=action.task_id,
            run_id=running.id,
            run_type=running.kind,
            membership_id=membership_id,
            now=now,
        )

    async def _write[T](self, write: Callable[[LockedRun], Awaitable[T]], locked: LockedRun) -> T:
        """Await ``write`` and make sure the transaction that holds the lock is still open."""
        session = self._db.sync_session
        holding = session.get_transaction()
        value = await write(locked)
        if session.get_transaction() is not holding:
            raise RunStateError("a closing action must leave the transaction to its runner")
        return value

    async def _after(self, completed: CompletedRound) -> None:
        """Hand the computation over; the round has ended, so a failure is only logged."""
        try:
            await self._schedule.dispatch(completed.ticket)
            after_round_completed(completed)
        except Exception as error:
            _log.error(
                "roundCompleted task=%s round=%s outcome=follow_up_failed excType=%s",
                completed.task_id,
                completed.round_id,
                exc_type_name(error),
            )


def get_closing_action_runner(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> ClosingActionRunner:
    """FastAPI dependency: a ``ClosingActionRunner`` over the request's session."""
    return ClosingActionRunner(db, request.app.state.celery_app)
