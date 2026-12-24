"""Clearing the reviews nobody has, outside the request that submits (clarification Q10).

A submission only takes care of its own unit. After its response it hands one job over, whether
anybody can review or not and whether anything waits or not, so neither its time nor what it does
tells an annotator that there are reviewers. The job, ``ReviewBacklogService.clear``, runs in the
worker, or in this process after the response where jobs run in-process (Lite, development).

A job is safe to repeat and to run twice at once: it takes the lock of the run, and a unit that has
a reviewer is never given again. It works in portions, each with a transaction of its own, so
nobody waits long for the run. When it is lost or fails, the next submission, the next change of a
reviewer or the daily work catches up; it is not retried. The daily work does a bounded amount,
one portion per run in turn, and leaves the rest to the next day.

Every line goes to ``REVIEW_BACKLOG_LOGGER`` and holds only an outcome, a number and the type of an
exception: no task, no unit and nobody.
"""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from collections.abc import Iterable, Iterator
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
)
from app.modules.task.service.review_assignment import tell_of_new_reviews
from app.modules.task.service.review_hand_out import can_review, hand_out_waiting
from app.modules.task.service.run_progress_reader import running_run
from app.modules.task.statuses import as_task_status

__all__ = [
    "ASSIGN_WAITING_REVIEWS_TASK",
    "BacklogLimits",
    "REVIEW_BACKLOG_LOGGER",
    "ReviewBacklogQueue",
    "ReviewBacklogService",
    "ReviewRun",
    "get_review_backlog_queue",
]

ASSIGN_WAITING_REVIEWS_TASK = "app.modules.task.tasks.assign_waiting_reviews"
"""The registered name of the job."""

RUNS_PER_PAGE = 100
"""How many runs it reads at a time."""

REVIEW_BACKLOG_LOGGER = "app.modules.task.review_backlog"

_log = logging.getLogger(REVIEW_BACKLOG_LOGGER)


@dataclass(frozen=True, slots=True)
class BacklogLimits:
    """How much the background work does before it lets others have their turn.

    Attributes:
        portion: How many units one transaction hands out at most.
        portions_per_pass: How many portions the daily work hands out at most, over all runs.
        pass_seconds: How long the daily work begins new portions; well below the 300 seconds
            maintenance work may take.
    """

    portion: int = 2_000
    portions_per_pass: int = 50
    pass_seconds: float = 240.0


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
        limits: How much to do at a time.
    """

    def __init__(self, db: Session, limits: BacklogLimits | None = None) -> None:
        self._db = db
        self._limits = limits or BacklogLimits()
        self._units = ReviewHandOutRepository(db)

    def clear(self, run: ReviewRun) -> int:
        """Hand out the units of the run that wait, as long as it is in progress.

        Returns:
            How many units got a reviewer. Zero without a lock when nothing waits or nobody can
            review.

        Raises:
            Exception: Whatever the database raises, after a rollback; the portions before stand.
        """
        news = _News()
        try:
            while self._one_portion(run, news):
                pass
        finally:
            news.tell()
        return news.given

    def _one_portion(self, run: ReviewRun, news: _News) -> bool:
        """Hand out one portion in a transaction of its own; return whether there was one."""
        try:
            if not self._can_go_on(run):
                return False
            # A write has to come first: on SQLite a transaction that has read cannot wait.
            self._db.rollback()
            self._units.lock_run_by_writing(run.run_id)
            given, reviewers = self._portion(run)
            if given:
                self._db.commit()
                news.add(run, given, reviewers)
            return bool(given)
        finally:
            self._db.rollback()

    def _can_go_on(self, run: ReviewRun) -> bool:
        """Whether something waits and somebody can review it, asked without a lock."""
        return self._units.has_waiting(run.run_id) and bool(can_review(self._db, run.task_id))

    def _portion(self, run: ReviewRun) -> tuple[int, tuple[uuid.UUID, ...]]:
        """Hand out one portion of the locked run; nothing when it is over by now."""
        status = as_task_status(read_task_status(self._db, run.task_id))
        running = running_run(status, read_current_cycle(self._db, run.task_id))
        if running is None or running.id != run.run_id:
            return 0, ()
        given, reviewers = hand_out_waiting(
            self._db, run.task_id, running, limit=self._limits.portion
        )
        return given, tuple(reviewers)

    def clear_all(self) -> int:
        """Hand out what waits in every task, within the limits of a pass.

        Every run gets one portion, the oldest first, and then those that had one get another, so
        a run with more than its share never keeps the others waiting. A run that nobody can
        review costs nothing of the limit. What is left is for the next day; what fails in one run
        does not stop the others.

        Returns:
            How many units got a reviewer.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The runs could not be read.
        """
        news, left = _News(), self._limits.portions_per_pass
        until = time.monotonic() + self._limits.pass_seconds
        runs: Iterable[ReviewRun] = self._waiting_runs()
        try:
            while True:
                served: list[ReviewRun] = []
                for run in runs:
                    if left <= 0 or time.monotonic() >= until:
                        return news.given
                    if self._try_portion(run, news):
                        served.append(run)
                        left -= 1
                if not served:
                    return news.given
                runs = served
        finally:
            news.tell()

    def _waiting_runs(self) -> Iterator[ReviewRun]:
        """Read the runs with waiting units page by page, the oldest first."""
        after = None
        while page := self._units.runs_with_waiting(after, RUNS_PER_PAGE):
            self._db.rollback()
            yield from (ReviewRun(found.task_id, found.run_id) for found in page)
            after = page[-1]

    def _try_portion(self, run: ReviewRun, news: _News) -> bool:
        """Hand out one portion; a database error is logged and stops this run only."""
        try:
            return self._one_portion(run, news)
        except SQLAlchemyError as error:
            _log.warning("reviewBacklog outcome=failed excType=%s", type(error).__name__)
            return False


class _News:
    """What was handed out so far, to tell each reviewer once per run at the end."""

    def __init__(self) -> None:
        self.given = 0
        self._told: dict[ReviewRun, set[uuid.UUID]] = {}

    def add(self, run: ReviewRun, given: int, reviewers: Iterable[uuid.UUID]) -> None:
        self.given += given
        self._told.setdefault(run, set()).update(reviewers)

    def tell(self) -> None:
        for run, reviewers in self._told.items():
            tell_of_new_reviews(run.task_id, run.run_id, tuple(reviewers))


def get_review_backlog_queue(request: Request) -> ReviewBacklogQueue:
    """FastAPI dependency: the queue over the app's Celery."""
    return ReviewBacklogQueue(request.app.state.celery_app)
