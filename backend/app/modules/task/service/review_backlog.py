"""Clearing the reviews nobody has, outside the request that submits (clarification Q10).

A submission only takes care of its own unit. After its response it hands one job over, whether
anybody can review or not and whether anything waits or not, so neither its time nor what it does
tells an annotator that there are reviewers. The job, ``ReviewBacklogService.clear``, runs in the
worker, or in this process after the response where jobs run in-process (Lite, development).

A job is safe to repeat and to run twice at once: it takes the lock of the run, and a unit that has
a reviewer is never given again. It works in portions, each with a transaction of its own, so
nobody waits long for the run. When it is lost or fails, the next submission, the next change of a
reviewer or the daily work catches up; it is not retried.

Every line goes to ``REVIEW_BACKLOG_LOGGER`` and holds only an outcome, a number and the type of an
exception: no task, no unit and nobody.
"""

import asyncio
import logging
import uuid
from dataclasses import dataclass

from celery import Celery
from fastapi import Request
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.celery_app import QUEUE_DEFAULT, QUEUE_ERRORS
from app.modules.task.repository import (
    ReviewHandOutRepository,
    read_current_cycle,
    read_task_status,
    review_hand_out,
)
from app.modules.task.service.review_assignment import tell_of_new_reviews
from app.modules.task.service.review_hand_out import can_review, hand_out_waiting
from app.modules.task.service.run_progress_reader import running_run
from app.modules.task.statuses import as_task_status

__all__ = [
    "ASSIGN_WAITING_REVIEWS_TASK",
    "REVIEW_BACKLOG_LOGGER",
    "ReviewBacklogQueue",
    "ReviewBacklogService",
    "ReviewRun",
    "get_review_backlog_queue",
]

ASSIGN_WAITING_REVIEWS_TASK = "app.modules.task.tasks.assign_waiting_reviews"
"""The registered name of the job."""

REVIEW_BACKLOG_LOGGER = "app.modules.task.review_backlog"

_log = logging.getLogger(REVIEW_BACKLOG_LOGGER)


@dataclass(frozen=True, slots=True)
class ReviewRun:
    """The run whose waiting reviews a job looks at."""

    task_id: uuid.UUID
    run_id: uuid.UUID


class ReviewBacklogQueue:
    """Hands the job over; used after the response was sent.

    Args:
        celery_app: The app the job is published through; when ``task_always_eager`` is on (Lite
            tier only) it runs in a thread of this process.
    """

    def __init__(self, celery_app: Celery) -> None:
        self._celery = celery_app

    async def clear(self, run: ReviewRun | None) -> None:
        """Ask for the run's waiting reviews to be handed out; ``None`` asks for nothing.

        A queue that is down is logged and nothing more: the submission is stored.
        """
        if run is None:
            return
        job = self._celery.tasks[ASSIGN_WAITING_REVIEWS_TASK]
        args = (str(run.task_id), str(run.run_id))
        try:
            # Publishing blocks for as long as a queue that is down makes it wait.
            await asyncio.to_thread(job.apply_async, args=args, queue=QUEUE_DEFAULT)
        except QUEUE_ERRORS as error:
            _log.warning(
                "reviewBacklog outcome=queue_unavailable excType=%s",
                type(error.__cause__ or error).__name__,
            )


class ReviewBacklogService:
    """Hands out what waits, in transactions of its own.

    Args:
        db: The job's sync session.
    """

    def __init__(self, db: Session) -> None:
        self._db = db
        self._units = ReviewHandOutRepository(db)

    def clear(self, run: ReviewRun) -> int:
        """Hand out the units of the run that wait, as long as it is in progress.

        Returns:
            How many units got a reviewer. Zero without a lock when nothing waits or nobody can
            review.

        Raises:
            Exception: Whatever the database raises, after a rollback; the portions before stand.
        """
        total, told = 0, set[uuid.UUID]()
        try:
            while self._units.has_waiting(run.run_id) and can_review(self._db, run.task_id):
                # A write has to come first: on SQLite a transaction that has read cannot wait.
                self._db.rollback()
                self._units.lock_run_by_writing(run.run_id)
                given, reviewers = self._portion(run)
                if not given:
                    break
                self._db.commit()
                total += given
                told.update(reviewers)
        finally:
            self._db.rollback()
        if told:
            tell_of_new_reviews(run.task_id, run.run_id, tuple(told))
        return total

    def _portion(self, run: ReviewRun) -> tuple[int, tuple[uuid.UUID, ...]]:
        """Hand out one portion of the locked run; nothing when it is over by now."""
        status = as_task_status(read_task_status(self._db, run.task_id))
        running = running_run(status, read_current_cycle(self._db, run.task_id))
        if running is None or running.id != run.run_id:
            return 0, ()
        limit = review_hand_out.PORTION
        given, reviewers = hand_out_waiting(self._db, run.task_id, running, limit=limit)
        return given, tuple(reviewers)

    def clear_all(self) -> int:
        """Hand out what waits in every task; what fails in one is left to the next day.

        Returns:
            How many units got a reviewer.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The tasks could not be read.
        """
        found = [ReviewRun(*each) for each in self._units.runs_with_waiting()]
        self._db.rollback()
        total = 0
        for run in found:
            try:
                total += self.clear(run)
            except SQLAlchemyError as error:
                _log.warning("reviewBacklog outcome=failed excType=%s", type(error).__name__)
        return total


def get_review_backlog_queue(request: Request) -> ReviewBacklogQueue:
    """FastAPI dependency: the queue over the app's Celery."""
    return ReviewBacklogQueue(request.app.state.celery_app)
