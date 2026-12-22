"""Data access of the trial-round IAA jobs (iaa-calculation-interface design D6).

A job is one ``submission`` of a round's dry run. Every step is an ``UPDATE`` conditioned on
the status it may leave, so a step that changes no row belongs to an attempt that is no
longer current and its caller rolls back. Rows are written in the order ``submission`` ->
``task_trial_round`` -> ``task_trial_iaa_result``. ``IaaJobRepository`` works on the
worker's sync session. Nothing here commits, reads an annotation or reads the ground truth
(Hard Rule 6): the caller owns the transaction.
"""

import typing
import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, CursorResult, Update, and_, func, literal, select, update
from sqlalchemy.orm import Session

from app.core.db import UtcDateTime, dialect_insert
from app.modules.task.iaa_calculation import IaaRound
from app.modules.task.models import (
    Submission,
    TaskConfigVersion,
    TaskRun,
    TaskRunCycle,
    TaskTrialIaaResult,
    TaskTrialRound,
)

__all__ = ["IaaJobContext", "IaaJobRepository", "IaaResultValues"]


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


def _changed(result: object) -> bool:
    return int(typing.cast("CursorResult[Any]", result).rowcount) == 1


def _round_of_run() -> ColumnElement[bool]:
    """The round of the run, in the run's own publish cycle."""
    return and_(
        TaskTrialRound.task_id == TaskRun.task_id,
        TaskTrialRound.id == TaskRun.trial_round_id,
        TaskTrialRound.task_run_cycle_id == TaskRun.task_run_cycle_id,
    )


def _cycle_of_round() -> ColumnElement[bool]:
    return and_(
        TaskRunCycle.task_id == TaskTrialRound.task_id,
        TaskRunCycle.id == TaskTrialRound.task_run_cycle_id,
    )


def _config_of_cycle() -> ColumnElement[bool]:
    return and_(
        TaskConfigVersion.task_id == TaskRunCycle.task_id,
        TaskConfigVersion.id == TaskRunCycle.config_version_id,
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
        .join(
            Submission,
            and_(Submission.task_id == TaskRun.task_id, Submission.task_run_id == TaskRun.id),
        )
        .where(Submission.id == submission_id)
        .scalar_subquery()
    )
    return (
        update(TaskTrialRound)
        .where(TaskTrialRound.id == round_id, TaskTrialRound.iaa_computation_status == "pending")
        .values(iaa_computation_status="failed")
        .execution_options(synchronize_session=False)
    )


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
        return _changed(result)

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
            .join(
                TaskRun,
                and_(TaskRun.task_id == Submission.task_id, TaskRun.id == Submission.task_run_id),
            )
            .join(TaskTrialRound, _round_of_run())
            .join(TaskRunCycle, _cycle_of_round())
            .join(TaskConfigVersion, _config_of_cycle())
            .where(Submission.id == submission_id, TaskRun.run_type == "dry_run")
        ).one_or_none()
        if row is None:
            return None
        return IaaJobContext(
            submission_id=submission_id,
            round=IaaRound(
                task_id=row.task_id,
                trial_round_id=row.trial_round_id,
                task_run_id=row.task_run_id,
                config_version_id=row.config_version_id,
            ),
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
        if not _changed(job):
            return False
        trial_round = self._session.execute(
            update(TaskTrialRound)
            .where(
                TaskTrialRound.id == context.round.trial_round_id,
                TaskTrialRound.iaa_computation_status == "pending",
            )
            .values(iaa_computation_status="done")
            .execution_options(synchronize_session=False)
        )
        if not _changed(trial_round):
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
        if not _changed(self._session.execute(_fail_job(submission_id, from_statuses, code, at))):
            return False
        self._session.execute(_fail_round_of(submission_id))
        return True
