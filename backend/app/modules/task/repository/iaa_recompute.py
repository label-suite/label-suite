"""Putting computed rounds back to waiting (iaa-computing design D6).

A round that waits has no result, so the old one is deleted in the transaction that adds the new
job. Rows are locked as a manual retry does it: the round first, then a new job. The statements
are built from the functions of ``iaa_jobs.py``. Nothing here commits, and of a result only the
identifier of its algorithm is read (Hard Rule 6).
"""

import uuid
from collections.abc import Callable, Collection

from sqlalchemy import delete, func, insert, select
from sqlalchemy.orm import Session

from app.modules.task.iaa_calculation import IaaRound
from app.modules.task.models import Submission, TaskRun, TaskRunCycle, TaskTrialIaaResult
from app.modules.task.models import TaskTrialRound as Round
from app.modules.task.repository.iaa_job_values import IaaJobValues
from app.modules.task.repository.iaa_jobs import (
    changed,
    cycle_of_round,
    job_columns,
    jobs_of_run,
    move_round,
    round_of_run,
)

__all__ = ["IaaRecomputeRepository"]


class IaaRecomputeRepository:
    """Finds and requeues computed rounds on a worker's sync session; never commits.

    Every method passes a ``sqlalchemy.exc.SQLAlchemyError`` on unchanged.

    Args:
        session: The worker session; its transactions belong to the calling service.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def computed_by(self, versions: Collection[str], limit: int) -> list[IaaRound]:
        """Return the computed rounds whose result comes from one of these algorithms.

        Args:
            versions: The algorithm identifiers, compared as a whole.
            limit: Maximum rounds to return.

        Returns:
            The rounds by the time they ended, then id.
        """
        found = self._session.execute(
            select(Round.task_id, Round.id, TaskRun.id, TaskRunCycle.config_version_id)
            .join(TaskTrialIaaResult, TaskTrialIaaResult.trial_round_id == Round.id)
            .join(TaskRun, round_of_run())
            .join(TaskRunCycle, cycle_of_round())
            .where(
                TaskTrialIaaResult.algorithm_version.in_(versions),
                Round.iaa_computation_status == "done",
                TaskRun.run_type == "dry_run",
            )
            .order_by(Round.completed_at, Round.id)
            .limit(limit)
        )
        return [IaaRound(*row) for row in found]

    def requeue(
        self,
        trial_round: IaaRound,
        versions: Collection[str],
        job: Callable[[int, uuid.UUID], IaaJobValues],
    ) -> uuid.UUID | None:
        """Put a computed round back to waiting: no result, and one more job.

        On PostgreSQL this waits for the row lock of the round.

        Args:
            trial_round: A round ``computed_by`` returned.
            versions: What it was asked for; a result of another algorithm is not deleted.
            job: Makes the job from its number and the member who triggered the last one.

        Returns:
            The new job. ``None`` when the round is no longer computed, its result is another
            one or it never had a job: the caller must roll back.
        """
        if not changed(
            self._session.execute(move_round(trial_round.trial_round_id, "done", "pending"))
        ):
            return None
        deleted = self._session.execute(
            delete(TaskTrialIaaResult)
            .where(
                TaskTrialIaaResult.trial_round_id == trial_round.trial_round_id,
                TaskTrialIaaResult.algorithm_version.in_(versions),
            )
            .execution_options(synchronize_session=False)
        )
        if not changed(deleted):
            return None
        jobs = jobs_of_run(trial_round.task_run_id)
        member = self._session.scalar(
            select(Submission.submitted_by_membership_id)
            .where(jobs)
            .order_by(Submission.created_at.desc(), Submission.id.desc())
            .limit(1)
        )
        if member is None:
            return None
        number = self._session.scalar(select(func.count()).select_from(Submission).where(jobs))
        columns = job_columns(job((number or 0) + 1, member))
        self._session.execute(insert(Submission).values(**columns))
        added: uuid.UUID = columns["id"]
        return added
