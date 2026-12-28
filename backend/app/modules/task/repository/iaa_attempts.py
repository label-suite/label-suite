"""Which attempt computes a job, and what it may still do (iaa-computing design §時間上限).

A message may be delivered twice, to two workers. An attempt is known by the time it began, which
the database writes and compares by its own clock: ``start`` returns it, and an attempt that was
taken over neither fails nor completes the job. Nothing here commits.
"""

import uuid
from collections.abc import Collection
from datetime import datetime

from sqlalchemy import ColumnElement, and_, or_, select, update
from sqlalchemy.orm import Session

from app.modules.task.iaa_calculation import ATTEMPT_LIMIT
from app.modules.task.models import Submission
from app.modules.task.repository.database_clock import DatabaseNow
from app.modules.task.repository.iaa_jobs import UNFINISHED, changed, job_failure, round_failure

__all__ = ["IaaAttemptRepository"]


def _held_by(attempt: ColumnElement[bool]) -> ColumnElement[bool]:
    """The job waits, or it runs and this is true of the attempt that runs it."""
    return or_(Submission.status == "pending", and_(Submission.status == "running", attempt))


def _worker_is_gone() -> ColumnElement[bool]:
    """The attempt began longer ago than one can take."""
    return Submission.started_at <= DatabaseNow(ago=ATTEMPT_LIMIT)


class IaaAttemptRepository:
    """Begins, checks and fails the attempts of a job on a worker's sync session; never commits.

    Every method passes a ``sqlalchemy.exc.SQLAlchemyError`` on unchanged.

    Args:
        session: The worker session; its transactions belong to the calling service.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def start(
        self,
        submission_id: uuid.UUID,
        celery_task_id: str | None,
        *,
        earlier: Collection[str] = (),
    ) -> datetime | None:
        """Mark a job as running unless another attempt is computing it.

        How long ago an attempt began is told by the database's clock alone.

        Args:
            submission_id: The job.
            celery_task_id: The id of the message that delivered it.
            earlier: The ids of the attempts this one follows; they ended when they sent it.

        Returns:
            When this attempt began, as stored: what ``complete`` and ``fail_attempt`` know it
            by. ``None`` when the job has ended, does not exist or was begun
            less than ``ATTEMPT_LIMIT`` ago by an attempt that is not among ``earlier``.
        """
        return self._session.scalar(
            update(Submission)
            .where(
                Submission.id == submission_id,
                _held_by(or_(_worker_is_gone(), Submission.celery_task_id.in_(earlier))),
            )
            .values(status="running", celery_task_id=celery_task_id, started_at=DatabaseNow())
            .returning(Submission.started_at)
            .execution_options(synchronize_session=False)
        )

    def is_held(self, submission_id: uuid.UUID, started_at: datetime) -> bool:
        """Return whether the attempt that began at ``started_at`` still runs the job."""
        held = select(Submission.id).where(
            Submission.id == submission_id,
            Submission.status == "running",
            Submission.started_at == started_at,
        )
        return self._session.scalar(held) is not None

    def fail_attempt(
        self, submission_id: uuid.UUID, started_at: datetime | None, code: str, at: datetime
    ) -> bool:
        """Fail the job and its round for the attempt that began at ``started_at``.

        Args:
            submission_id: The job.
            started_at: What ``start`` returned to this attempt; ``None`` when it could not
                begin. Then a job whose worker is gone may be failed as well.
            code: The failure code.
            at: When it failed.

        Returns:
            Whether the job was failed; ``False`` when it has ended or another attempt has it.
        """
        own = _worker_is_gone() if started_at is None else Submission.started_at == started_at
        failed = job_failure(submission_id, UNFINISHED, code, at).where(_held_by(own))
        if not changed(self._session.execute(failed)):
            return False
        self._session.execute(round_failure(submission_id))
        return True
