"""Ending the IAA jobs nothing else can end (iaa-calculation-interface design D9; Q3).

A killed worker, a lost message or a queue and a database that were down together leave a
job waiting or running for good, and its round with no way to retry. Once a day every job
that has not ended an hour after it was created fails together with its round. Each job has
its own transaction, through the same statements as the worker, so a job that cannot be
written stops no other and an attempt still running finds out when it writes.
"""

from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.clock import Clock, utc_now
from app.modules.task.iaa_calculation import OVERDUE
from app.modules.task.repository import IaaJobRepository

__all__ = ["MAX_JOBS_PER_RUN", "OVERDUE_AFTER", "IaaOverdueOutcome", "IaaOverdueService"]

OVERDUE_AFTER = timedelta(hours=1)
"""A job this old that has not ended is overdue; exactly this old counts."""

MAX_JOBS_PER_RUN = 500
"""Jobs one run ends at most; the rest wait for the next run."""


@dataclass(frozen=True)
class IaaOverdueOutcome:
    """What one clean-up run did.

    Attributes:
        failed: How many jobs were failed.
        complete: Whether every overdue job was handled: none over the limit, none unwritten.
    """

    failed: int
    complete: bool


class IaaOverdueService:
    """Fails the overdue jobs and their rounds.

    Args:
        db: The daily task's sync session; this service commits it once per job.
        clock: The current UTC time.
    """

    def __init__(self, db: Session, *, clock: Clock = utc_now) -> None:
        self._db = db
        self._clock = clock
        self._jobs = IaaJobRepository(db)

    def run(self) -> IaaOverdueOutcome:
        """Fail the oldest overdue jobs, at most ``MAX_JOBS_PER_RUN``; safe to repeat.

        A job that ends on its own meanwhile is left as it is and not counted. A job whose
        write fails is rolled back and left to the next run.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The overdue jobs could not be read.
        """
        now = self._clock()
        found = self._jobs.overdue(now - OVERDUE_AFTER, MAX_JOBS_PER_RUN + 1)
        self._db.rollback()
        complete = len(found) <= MAX_JOBS_PER_RUN
        failed = 0
        for submission_id in found[:MAX_JOBS_PER_RUN]:
            try:
                ended = self._jobs.fail_job(submission_id, ("pending", "running"), OVERDUE, now)
                self._db.commit()
            except SQLAlchemyError:
                self._db.rollback()
                complete = False
            else:
                failed += ended
        return IaaOverdueOutcome(failed=failed, complete=complete)
