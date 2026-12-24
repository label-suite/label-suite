"""Data access of the trial-round IAA jobs (iaa-calculation-interface design D6).

A job is one ``submission`` of a round's dry run. Every step is an ``UPDATE`` conditioned on
the status it may leave, so a step that changes no row belongs to an attempt that is no
longer current and its caller rolls back. Rows are written in the order ``submission`` ->
``task_trial_round`` -> ``task_trial_iaa_result``; a retry moves the round first and then
adds a new job, so it never waits for an existing one. ``AsyncIaaJobRepository`` works on a
request's session and ``IaaJobRepository`` on the worker's; both fail a job through the same
statements. ``iaa_recompute.py`` builds its statements from the same functions. Nothing here
commits, reads an annotation or reads the ground truth (Hard Rule 6): the caller owns the
transaction.
"""

import typing
import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import (
    ColumnElement,
    CursorResult,
    Row,
    ScalarSelect,
    Select,
    Update,
    and_,
    func,
    literal,
    select,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.db import UtcDateTime, dialect_insert
from app.modules.task.iaa_calculation import IaaRound, IaaTicket
from app.modules.task.models import (
    Submission,
    TaskConfigVersion,
    TaskRun,
    TaskRunCycle,
    TaskTrialIaaResult,
    TaskTrialRound,
)

__all__ = [
    "AsyncIaaJobRepository",
    "IaaJobContext",
    "IaaJobRepository",
    "IaaJobValues",
    "IaaResultValues",
    "IaaRunRow",
    "changed",
    "cycle_of_round",
    "job_columns",
    "jobs_of_run",
    "move_round",
    "round_of_run",
]

_KEY_PATTERN = "iaa:%"
"""Matches every key ``attempt_key`` builds."""


@dataclass(frozen=True)
class IaaRunRow:
    """A trial round with the dry run and the config version it was published with.

    Attributes:
        round: The identifiers of the four.
        ended_at: When the round ended; ``None`` while it is still being annotated.
    """

    round: IaaRound
    ended_at: datetime | None


@dataclass(frozen=True)
class IaaJobValues:
    """A new waiting job.

    Attributes:
        round: The round to compute.
        membership_id: The member whose action triggered it.
        idempotency_key: ``attempt_key`` of this attempt; unique within the run.
        request_digest: Hex SHA-256 of the request; holds no answer.
        created_at: When it was requested.
    """

    round: IaaRound
    membership_id: uuid.UUID
    idempotency_key: str
    request_digest: str
    created_at: datetime


@dataclass(frozen=True)
class IaaJobContext:
    """What one job computes; plain values, still readable after a rollback.

    Attributes:
        submission_id: The job.
        round: The round and the run and config version it was published with.
        config_payload: The config version frozen by the round's publish cycle.
    """

    submission_id: uuid.UUID
    round: IaaRound
    config_payload: Mapping[str, Any]


@dataclass(frozen=True)
class IaaResultValues:
    """The result row of one round, without its key and time.

    Attributes:
        result_schema_version: The format version of ``result_payload``.
        algorithm_version: The identifiers of the algorithms used.
        input_digest: Hex SHA-256 of what the result was computed from; holds no answer.
        result_payload: One entry per computed output type.
    """

    result_schema_version: int
    algorithm_version: str
    input_digest: str
    result_payload: dict[str, Any]


def changed(result: object) -> bool:
    """Return whether a write changed exactly one row."""
    return int(typing.cast("CursorResult[Any]", result).rowcount) == 1


def job_columns(values: IaaJobValues) -> dict[str, Any]:
    """Return the columns of a new waiting job."""
    return {
        "id": uuid.uuid4(),
        "task_id": values.round.task_id,
        "task_run_id": values.round.task_run_id,
        "submitted_by_membership_id": values.membership_id,
        "idempotency_key": values.idempotency_key,
        "request_digest": values.request_digest,
        "status": "pending",
        "created_at": values.created_at,
    }


def _run_of_job() -> ColumnElement[bool]:
    return and_(TaskRun.task_id == Submission.task_id, TaskRun.id == Submission.task_run_id)


def round_of_run() -> ColumnElement[bool]:
    """The round of the run, in the run's own publish cycle."""
    return and_(
        TaskTrialRound.task_id == TaskRun.task_id,
        TaskTrialRound.id == TaskRun.trial_round_id,
        TaskTrialRound.task_run_cycle_id == TaskRun.task_run_cycle_id,
    )


def cycle_of_round() -> ColumnElement[bool]:
    """The publish cycle of the round."""
    return and_(
        TaskRunCycle.task_id == TaskTrialRound.task_id,
        TaskRunCycle.id == TaskTrialRound.task_run_cycle_id,
    )


def jobs_of_run(run_id: uuid.UUID) -> ColumnElement[bool]:
    """The IAA jobs of a run, whatever became of them."""
    return and_(Submission.task_run_id == run_id, Submission.idempotency_key.like(_KEY_PATTERN))


def _config_of_cycle() -> ColumnElement[bool]:
    return and_(
        TaskConfigVersion.task_id == TaskRunCycle.task_id,
        TaskConfigVersion.id == TaskRunCycle.config_version_id,
    )


def move_round(
    round_id: uuid.UUID | ScalarSelect[uuid.UUID | None], source: str, target: str
) -> Update:
    """Move the round to ``target`` while it is in ``source``."""
    return (
        update(TaskTrialRound)
        .where(TaskTrialRound.id == round_id, TaskTrialRound.iaa_computation_status == source)
        .values(iaa_computation_status=target)
        .execution_options(synchronize_session=False)
    )


def _fail_job(
    submission_id: uuid.UUID, from_statuses: Collection[str], code: str, at: datetime
) -> Update:
    """Fail the job while it is in one of ``from_statuses``."""
    return (
        update(Submission)
        .where(Submission.id == submission_id, Submission.status.in_(from_statuses))
        .values(status="failed", failure_code=code, finished_at=at)
        .execution_options(synchronize_session=False)
    )


def _fail_round_of(submission_id: uuid.UUID) -> Update:
    """Fail the round the job computes while it waits; no row when its run has no round."""
    round_id = (
        select(TaskRun.trial_round_id)
        .join(Submission, _run_of_job())
        .where(Submission.id == submission_id)
        .scalar_subquery()
    )
    return move_round(round_id, "pending", "failed")


def _dry_runs_of(
    task_id: uuid.UUID,
) -> Select[uuid.UUID, datetime | None, uuid.UUID, uuid.UUID]:
    """The task's trial rounds, each with its dry run and frozen config version."""
    return (
        select(
            TaskTrialRound.id.label("trial_round_id"),
            TaskTrialRound.completed_at,
            TaskRun.id.label("task_run_id"),
            TaskRunCycle.config_version_id,
        )
        .join(TaskRun, round_of_run())
        .join(TaskRunCycle, cycle_of_round())
        .where(TaskTrialRound.task_id == task_id, TaskRun.run_type == "dry_run")
    )


def _run_row(
    task_id: uuid.UUID, row: Row[uuid.UUID, datetime | None, uuid.UUID, uuid.UUID] | None
) -> IaaRunRow | None:
    if row is None:
        return None
    return IaaRunRow(
        round=IaaRound(task_id, row.trial_round_id, row.task_run_id, row.config_version_id),
        ended_at=row.completed_at,
    )


class AsyncIaaJobRepository:
    """Requests, requeues and fails jobs on a request's async session; never commits.

    Every method passes a ``sqlalchemy.exc.SQLAlchemyError`` on unchanged.

    Args:
        session: The async session; its transaction belongs to the caller.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def dry_run_of(self, task_id: uuid.UUID, round_id: uuid.UUID) -> IaaRunRow | None:
        """Return the round and its dry run, or ``None`` when the task has no such round."""
        statement = _dry_runs_of(task_id).where(TaskTrialRound.id == round_id)
        return _run_row(task_id, (await self._session.execute(statement)).one_or_none())

    async def latest_ended_round(self, task_id: uuid.UUID) -> IaaRunRow | None:
        """Return the task's newest ended round, in any publish cycle, or ``None``.

        The newest goes by the numbers of its cycle and of the round, never by a time: two
        rounds may have ended at the same moment.
        """
        statement = (
            _dry_runs_of(task_id)
            .where(TaskTrialRound.completed_at.is_not(None))
            .order_by(TaskRunCycle.cycle_no.desc(), TaskTrialRound.round_no.desc())
            .limit(1)
        )
        return _run_row(task_id, (await self._session.execute(statement)).one_or_none())

    async def requeue_failed_round(self, round_id: uuid.UUID) -> bool:
        """Put a failed round back to waiting; on PostgreSQL this waits for its row lock.

        Returns:
            Whether the round was failed and now waits; only one of two callers gets it.
        """
        result = await self._session.execute(move_round(round_id, "failed", "pending"))
        return changed(result)

    async def next_attempt(self, run_id: uuid.UUID) -> int:
        """Return the number of the run's next job; jobs are never deleted."""
        existing = await self._session.scalar(
            select(func.count()).select_from(Submission).where(jobs_of_run(run_id))
        )
        return (existing or 0) + 1

    async def add_job(self, values: IaaJobValues) -> IaaTicket:
        """Add a waiting job unless the run already has one with the same key.

        On PostgreSQL this waits for a concurrent transaction adding the same key.

        Args:
            values: The new job.

        Returns:
            The new job, or the existing one with ``created=False``.
        """
        submission_id = await self._session.scalar(
            dialect_insert(self._session, Submission)
            .values(**job_columns(values))
            .on_conflict_do_nothing(
                index_elements=[Submission.task_run_id, Submission.idempotency_key]
            )
            .returning(Submission.id)
        )
        if submission_id is not None:
            return IaaTicket(submission_id, created=True)
        existing = await self._session.scalars(
            select(Submission.id).where(
                Submission.task_run_id == values.round.task_run_id,
                Submission.idempotency_key == values.idempotency_key,
            )
        )
        return IaaTicket(existing.one(), created=False)

    async def fail_job(
        self, submission_id: uuid.UUID, from_statuses: Collection[str], code: str, at: datetime
    ) -> bool:
        """Fail the job, then the round it computes; see ``IaaJobRepository.fail_job``."""
        failed = await self._session.execute(_fail_job(submission_id, from_statuses, code, at))
        if not changed(failed):
            return False
        await self._session.execute(_fail_round_of(submission_id))
        return True


class IaaJobRepository:
    """Moves one job and its round on a worker's sync session; never commits.

    Every method passes a ``sqlalchemy.exc.SQLAlchemyError`` on unchanged.

    Args:
        session: The worker session; its transactions belong to the calling service.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def start(self, submission_id: uuid.UUID, celery_task_id: str | None, at: datetime) -> bool:
        """Mark a job that has not ended as running; a retry keeps the first start time.

        Args:
            submission_id: The job.
            celery_task_id: The id of the message that delivered it.
            at: When this attempt started.

        Returns:
            Whether the job may run; ``False`` when it has ended or does not exist.
        """
        result = self._session.execute(
            update(Submission)
            .where(Submission.id == submission_id, Submission.status.in_(("pending", "running")))
            .values(
                status="running",
                celery_task_id=celery_task_id,
                started_at=func.coalesce(Submission.started_at, literal(at, UtcDateTime())),
            )
            .execution_options(synchronize_session=False)
        )
        return changed(result)

    def context(self, submission_id: uuid.UUID) -> IaaJobContext | None:
        """Read what the job computes.

        Args:
            submission_id: The job.

        Returns:
            The round, run and frozen config, or ``None`` when the job's run is not a dry run
            of a round in the same publish cycle.
        """
        row = self._session.execute(
            select(
                Submission.task_id,
                TaskTrialRound.id.label("trial_round_id"),
                TaskRun.id.label("task_run_id"),
                TaskConfigVersion.id.label("config_version_id"),
                TaskConfigVersion.config_payload,
            )
            .join(TaskRun, _run_of_job())
            .join(TaskTrialRound, round_of_run())
            .join(TaskRunCycle, cycle_of_round())
            .join(TaskConfigVersion, _config_of_cycle())
            .where(Submission.id == submission_id, TaskRun.run_type == "dry_run")
        ).one_or_none()
        if row is None:
            return None
        return IaaJobContext(
            submission_id=submission_id,
            round=IaaRound(row.task_id, row.trial_round_id, row.task_run_id, row.config_version_id),
            config_payload=row.config_payload,
        )

    def complete(self, context: IaaJobContext, result: IaaResultValues, at: datetime) -> bool:
        """Finish the job and its round and store the result, in that order.

        Args:
            context: The job as read before computing.
            result: The complete result of the round.
            at: When the computation finished.

        Returns:
            Whether everything was written. On ``False`` the job is no longer running or its
            round no longer waits, and the caller must roll back.
        """
        job = self._session.execute(
            update(Submission)
            .where(Submission.id == context.submission_id, Submission.status == "running")
            .values(status="done", finished_at=at)
            .execution_options(synchronize_session=False)
        )
        if not changed(job):
            return False
        trial_round = self._session.execute(
            move_round(context.round.trial_round_id, "pending", "done")
        )
        if not changed(trial_round):
            return False
        values = {
            "result_schema_version": result.result_schema_version,
            "algorithm_version": result.algorithm_version,
            "input_digest": result.input_digest,
            "result_payload": result.result_payload,
            "computed_at": at,
        }
        self._session.execute(
            dialect_insert(self._session, TaskTrialIaaResult)
            .values(trial_round_id=context.round.trial_round_id, **values)
            .on_conflict_do_update(index_elements=[TaskTrialIaaResult.trial_round_id], set_=values)
        )
        return True

    def fail_job(
        self, submission_id: uuid.UUID, from_statuses: Collection[str], code: str, at: datetime
    ) -> bool:
        """Fail the job, then the round it computes.

        Args:
            submission_id: The job.
            from_statuses: The job statuses that may turn into a failure.
            code: The failure code.
            at: When it failed.

        Returns:
            Whether the job was failed; when not, the round is left alone too.
        """
        if not changed(self._session.execute(_fail_job(submission_id, from_statuses, code, at))):
            return False
        self._session.execute(_fail_round_of(submission_id))
        return True

    def overdue(self, before: datetime, limit: int) -> list[uuid.UUID]:
        """Return the oldest jobs of trial rounds created by ``before`` that have not ended.

        Args:
            before: Inclusive bound on the creation time.
            limit: Maximum jobs to return.

        Returns:
            The jobs' ids by creation time, then id.
        """
        return list(
            self._session.scalars(
                select(Submission.id)
                .join(TaskRun, _run_of_job())
                .where(
                    Submission.status.in_(("pending", "running")),
                    Submission.created_at <= before,
                    TaskRun.run_type == "dry_run",
                )
                .order_by(Submission.created_at, Submission.id)
                .limit(limit)
            )
        )
