"""Closing a task's current cycle and retrying its agreement (system-design §三個動作).

Each call of ``TaskLifecycleService`` owns one transaction. Its first write is the lock
publishing, member changes and closing actions use, so it runs after or before each of them,
never in between, and looks at the task again once it holds it. The request names the cycle and
the round the caller saw: whatever arrives late or twice no longer matches and is refused.
A refusal ends in a rollback and leaves no trace, not even the task's ``updated_at``. The reason
a task goes back to draft is stored on the cycle and goes nowhere else: no log, record or
response carries it, because it may quote an answer (Hard Rule 6).
"""

import uuid
from datetime import datetime
from typing import Annotated

from celery import Celery
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor
from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db, is_write_conflict
from app.core.errors import NotFoundError
from app.modules.task.closure_checks import closure_condition_problems, reason_problems
from app.modules.task.errors import TaskClosureInvalidError, TaskLifecycleStateChangedError
from app.modules.task.iaa_calculation import IaaTicket
from app.modules.task.repository import (
    AsyncIaaJobRepository,
    CurrentCycle,
    LatestRound,
    RunProgressRepository,
    TaskMembershipRepository,
    TaskMemberWriteRepository,
    TaskRepository,
    TrialRoundRepository,
)
from app.modules.task.run_progress import official_conditions
from app.modules.task.schemas import (
    CycleCloseReason,
    TaskCycleClosureCreate,
    TaskCycleClosureData,
    TaskIaaRetryCreate,
    TaskIaaRetryData,
)
from app.modules.task.service.iaa_schedule import IaaDispatchStatus, IaaScheduleService
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.problems import problem_details
from app.modules.task.service.refusal import explain_refusal
from app.modules.task.service.round_completion import RunStateError
from app.modules.task.service.run_progress_reader import ReviewProgressReader, RunProgressReader
from app.modules.task.service.status_changes import StatusChange, StatusChangeWriter
from app.modules.task.statuses import TASK_STATUSES, TaskStatus

__all__ = ["TaskLifecycleService", "get_task_lifecycle_service"]

_FROM: dict[CycleCloseReason, TaskStatus] = {
    "returned_to_draft": "waiting_iaa_confirmation",
    "completed": "official_run_in_progress",
}
"""The one status each closure starts from."""


class TaskLifecycleService:
    """Moves a task on for one granted project leader and owns the transactions.

    Args:
        db: The request's session; written and committed.
        celery_app: The app a round's agreement is computed through.
        clock: The time of an action; read once.
        reviews: Where the review numbers come from; ``REVIEW_PROGRESS`` when omitted.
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
        self._locks = TaskMemberWriteRepository(db)
        self._members = TaskMembershipRepository(db)
        self._jobs = AsyncIaaJobRepository(db)
        self._tasks = TaskRepository(db)
        self._rounds = TrialRoundRepository(db)
        self._runs = RunProgressRepository(db)
        self._progress = RunProgressReader(db, reviews=reviews)
        self._statuses = StatusChangeWriter(db)

    async def close(
        self, grant: AccessGrant, request: TaskCycleClosureCreate
    ) -> TaskCycleClosureData:
        """Close the task's current cycle: send it back to draft, or complete it.

        Only the cycle's closing, the task's status and one record are written; every round,
        list, assignment, annotation, exclusion, job and result stays as it is.

        Args:
            grant: The project leader's grant of the task-scoped request.
            request: What to close and how, as sent.

        Returns:
            What was closed and the task's new status.

        Raises:
            NotFoundError: The task is gone or archived, or the caller lost every role.
            PermissionDeniedError: The caller no longer leads the task.
            TaskLifecycleStateChangedError: The task is not in the status this closure starts
                from, its cycle or latest round is not the one named, or the database gave up on
                a concurrent write.
            TaskClosureInvalidError: The reason or a condition; ``errors`` lists every one.
            Exception: Anything else, after a rollback, unchanged: a server fault. When the
                commit itself failed the outcome is unknown.
        """
        try:
            return await self._close(grant, request)
        except BaseException as exc:
            await self._db.rollback()
            if is_write_conflict(exc):
                raise TaskLifecycleStateChangedError from None
            raise

    async def _close(
        self, grant: AccessGrant, request: TaskCycleClosureCreate
    ) -> TaskCycleClosureData:
        task_id, now = await self._lock(grant)
        cycle, latest = await self._seen(task_id, request)
        problems = reason_problems(request.kind, request.reason)
        if request.kind == "completed":
            progress = await self._progress.read(task_id, cycle.official_run_id)
            problems += closure_condition_problems(official_conditions(progress, latest.iaa_status))
        if problems:
            raise TaskClosureInvalidError(errors=problem_details(problems))

        completing = request.kind == "completed"
        after: TaskStatus = "completed" if completing else "draft"
        if not await self._runs.close_cycle(
            cycle.id, "completed" if completing else "rejected", request.reason.strip(), now
        ):
            raise RunStateError("the task's current cycle had already been closed")
        await self._statuses.move(
            task_id,
            StatusChange(
                before=_FROM[request.kind],
                after=after,
                reason_code="official_run_completed" if completing else "returned_to_draft",
                cycle_id=cycle.id if completing else None,
            ),
            AuditActor.user(grant.principal.user_id, grant.principal.role),
            now,
        )
        await self._db.commit()
        return TaskCycleClosureData(
            kind=request.kind, cycle_no=cycle.cycle_no, status=after, closed_at=now
        )

    async def _seen(
        self, task_id: uuid.UUID, request: TaskCycleClosureCreate
    ) -> tuple[CurrentCycle, LatestRound]:
        """Return the cycle to close and its latest round when they are what the caller saw."""
        task = await self._tasks.find_detail(task_id)
        if task is None:
            raise NotFoundError
        cycle = await self._rounds.current_cycle(task_id)
        latest = None if cycle is None else cycle.latest_round
        if (
            task.status != _FROM[request.kind]
            or cycle is None
            or latest is None
            or (cycle.cycle_no, latest.round_no) != (request.cycle_no, request.round_no)
        ):
            raise TaskLifecycleStateChangedError
        return cycle, latest

    async def retry_iaa(self, grant: AccessGrant, request: TaskIaaRetryCreate) -> TaskIaaRetryData:
        """Compute the agreement of the task's last ended round again, when it failed.

        The task's status is neither asked nor changed, and no record is written.

        Args:
            grant: The project leader's grant of the task-scoped request.
            request: The round the caller saw fail.

        Returns:
            The round, and whether its computation was handed over. When the queue is down
            the retry still stands: its job and the round have failed again.

        Raises:
            NotFoundError: The task is gone or archived, or the caller lost every role.
            PermissionDeniedError: The caller no longer leads the task.
            TaskLifecycleStateChangedError: The round is not the last one that ended or has not
                failed, or the database gave up on a concurrent write.
            Exception: Anything else, after a rollback, unchanged: a server fault. When the
                commit itself failed the outcome is unknown.
        """
        try:
            ticket = await self._requeue(grant, request)
        except BaseException as exc:
            await self._db.rollback()
            if is_write_conflict(exc):
                raise TaskLifecycleStateChangedError from None
            raise
        sent = await self._schedule.dispatch(ticket)
        return TaskIaaRetryData(
            cycle_no=request.cycle_no,
            round_no=request.round_no,
            queued=sent is IaaDispatchStatus.QUEUED,
        )

    async def _requeue(self, grant: AccessGrant, request: TaskIaaRetryCreate) -> IaaTicket:
        """Put the named round back to waiting with a new job, and commit."""
        task_id, _now = await self._lock(grant)
        latest = await self._jobs.latest_ended_round(task_id)
        named = (request.cycle_no, request.round_no)
        if latest is None or named != await self._runs.numbers_of(latest.round.trial_round_id):
            raise TaskLifecycleStateChangedError
        user_id = grant.principal.user_id
        membership_id = await self._members.active_id(task_id, user_id, "project_leader")
        if membership_id is None:
            raise RunStateError("the locked task has no membership of its project leader")
        ticket = await self._schedule.retry(task_id, membership_id)
        if ticket is None:
            raise TaskLifecycleStateChangedError
        await self._db.commit()
        return ticket

    async def _lock(self, grant: AccessGrant) -> tuple[uuid.UUID, datetime]:
        """Lock the granted task for its project leader; return it with the time used."""
        if grant.task_id is None:
            raise ValueError("a lifecycle action needs a task-scoped grant")
        now = self._clock()
        if not await self._locks.lock_task(grant.task_id, grant.principal.user_id, now):
            await explain_refusal(
                self._db,
                TaskRoleReader(),
                grant.principal,
                grant.task_id,
                allowed=TASK_STATUSES,
                refusal=TaskLifecycleStateChangedError,
                stale=TaskLifecycleStateChangedError,
            )
        return grant.task_id, now


def get_task_lifecycle_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> TaskLifecycleService:
    """FastAPI dependency: a ``TaskLifecycleService`` over the request's session."""
    return TaskLifecycleService(db, request.app.state.celery_app)
