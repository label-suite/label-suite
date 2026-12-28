"""Computing the rounds of the stand-in for real (iaa-computing design D6).

Spec ``iaa-calculation`` 「替身算過的回合換成真正的結果」. Once the stand-in is off, a daily job
puts the rounds it computed back to waiting and sends them again. Each round has a transaction of
its own, which is committed before its message is sent: in process the computation runs inside the
sending and would wait for our lock. When the queue takes no message the round fails, so that the
project leader has something to retry, and the others keep the old result until the next run. No
task status is read or changed.
"""

import uuid
from dataclasses import dataclass

from celery import Celery
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.celery_app import QUEUE_ERRORS, settings_of
from app.core.clock import Clock, utc_now
from app.modules.task.iaa_calculation import COMPUTE_ROUND_IAA_TASK, QUEUE_UNAVAILABLE, IaaRound
from app.modules.task.iaa_stand_in import StandInIaaCalculator
from app.modules.task.repository import IaaJobRepository, IaaRecomputeRepository
from app.modules.task.service.iaa_schedule import (
    DATABASE_ERRORS,
    job_message,
    log_queued,
    log_unqueued,
    new_job,
)

__all__ = [
    "MAX_ROUNDS_PER_RUN",
    "STAND_IN_VERSIONS",
    "IaaRecomputeOutcome",
    "IaaRecomputeService",
]

MAX_ROUNDS_PER_RUN = 100
"""Rounds one run sends at most; in process it is one, which is computed on the spot."""

STAND_IN_VERSIONS = frozenset({StandInIaaCalculator.algorithm_version})
"""The algorithm identifiers whose results are computed again."""


@dataclass(frozen=True)
class IaaRecomputeOutcome:
    """What one run did.

    Attributes:
        queued: How many rounds were sent.
        complete: Whether no round of the stand-in is left: none over the limit, none that
            could not be written or sent.
    """

    queued: int
    complete: bool


class IaaRecomputeService:
    """Sends the rounds of the stand-in to be computed again.

    Args:
        db: The daily task's sync session; this service commits it once per round.
        celery_app: The worker's app, with its settings.
        clock: The current UTC time.
    """

    def __init__(self, db: Session, celery_app: Celery, *, clock: Clock = utc_now) -> None:
        self._db = db
        self._celery = celery_app
        self._clock = clock
        self._rounds = IaaRecomputeRepository(db)

    def run(self) -> IaaRecomputeOutcome:
        """Requeue the oldest rounds of the stand-in, up to the limit; safe to repeat.

        Does nothing while the stand-in is on. A round that changed meanwhile, or that cannot be
        written, stays as it is. Stops at the first message the queue does not take.

        Raises:
            RuntimeError: The worker was assembled without validated settings.
            sqlalchemy.exc.SQLAlchemyError: The rounds could not be read.
        """
        settings = settings_of(self._celery)
        if settings is None:
            raise RuntimeError("recomputing needs configured worker settings")
        if settings.iaa_stand_in_enabled:
            return IaaRecomputeOutcome(queued=0, complete=True)
        limit = 1 if self._celery.conf.task_always_eager else MAX_ROUNDS_PER_RUN
        found = self._rounds.computed_by(STAND_IN_VERSIONS, limit + 1)
        self._db.rollback()
        complete, queued = len(found) <= limit, 0
        for trial_round in found[:limit]:
            try:
                submission_id = self._requeue(trial_round)
            except SQLAlchemyError:
                self._db.rollback()
                complete = False
                continue
            if submission_id is None:
                continue
            if not self._send(submission_id):
                return IaaRecomputeOutcome(queued=queued, complete=False)
            queued += 1
        return IaaRecomputeOutcome(queued=queued, complete=complete)

    def _requeue(self, trial_round: IaaRound) -> uuid.UUID | None:
        """Put one round back to waiting and commit; ``None`` when it was left as it is."""
        now = self._clock()
        submission_id = self._rounds.requeue(
            trial_round,
            STAND_IN_VERSIONS,
            lambda attempt, member: new_job(trial_round, member, attempt, now),
        )
        if submission_id is None:
            self._db.rollback()
        else:
            self._db.commit()
        return submission_id

    def _send(self, submission_id: uuid.UUID) -> bool:
        """Send a job that was committed; fail it when the queue does not take it."""
        try:
            self._celery.tasks[COMPUTE_ROUND_IAA_TASK].apply_async(**job_message(submission_id))
        except QUEUE_ERRORS as error:
            self._fail_unqueued(submission_id, error)
            return False
        log_queued(submission_id)
        return True

    def _fail_unqueued(self, submission_id: uuid.UUID, cause: Exception) -> None:
        unwritten: Exception | None = None
        try:
            IaaJobRepository(self._db).fail_job(
                submission_id, ("pending",), QUEUE_UNAVAILABLE, self._clock()
            )
            self._db.commit()
        except DATABASE_ERRORS as error:
            self._db.rollback()
            unwritten = error
        log_unqueued(submission_id, cause, unwritten)
