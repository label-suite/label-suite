"""Requesting, retrying and queueing a trial round's IAA (iaa-calculation-interface design D7).

``request`` and ``retry`` only write inside the caller's transaction, so the job stands or
falls with the status change that caused it (backend-agent-rules B4). ``dispatch`` runs after
that commit; when the queue refuses the message it fails the job and its round at once, so
the project leader has something to retry instead of a round that waits forever. None of
the three checks permissions or touches ``task.status``: that belongs to the caller.
"""

import asyncio
import hashlib
import logging
import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from celery import Celery
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import QUEUE_ERRORS, QUEUE_SCORING
from app.core.clock import Clock, utc_now
from app.modules.task.iaa_calculation import (
    COMPUTE_ROUND_IAA_TASK,
    IAA_LOGGER_NAME,
    NOT_RECORDED,
    QUEUE_UNAVAILABLE,
    IaaRound,
    IaaTicket,
    attempt_key,
    exc_type_name,
)
from app.modules.task.repository import AsyncIaaJobRepository, IaaJobValues

__all__ = [
    "DATABASE_ERRORS",
    "IaaDispatchStatus",
    "IaaScheduleService",
    "job_message",
    "log_queued",
    "log_unqueued",
    "new_job",
]

DATABASE_ERRORS = (SQLAlchemyError, OSError, TimeoutError)
"""What an unusable database raises; a refused connection is a driver's ``OSError``."""

_log = logging.getLogger(IAA_LOGGER_NAME)


class IaaDispatchStatus(StrEnum):
    """What ``dispatch`` did with a ticket."""

    QUEUED = "queued"
    ALREADY_REQUESTED = "already_requested"
    QUEUE_UNAVAILABLE = "queue_unavailable"


def _digest(trial_round: IaaRound, attempt: int) -> str:
    parts = (
        trial_round.task_id,
        trial_round.trial_round_id,
        trial_round.task_run_id,
        trial_round.config_version_id,
        attempt,
    )
    return hashlib.sha256("|".join(map(str, parts)).encode()).hexdigest()


def new_job(
    trial_round: IaaRound, membership_id: uuid.UUID, attempt: int, at: datetime
) -> IaaJobValues:
    """Return the round's job number ``attempt``, triggered by the member at that time."""
    return IaaJobValues(
        round=trial_round,
        membership_id=membership_id,
        idempotency_key=attempt_key(attempt),
        request_digest=_digest(trial_round, attempt),
        created_at=at,
    )


def job_message(submission_id: uuid.UUID) -> dict[str, Any]:
    """Return how a job is sent: its id alone, under its own id, to the ``scoring`` queue."""
    job_id = str(submission_id)
    return {"args": (job_id,), "task_id": job_id, "queue": QUEUE_SCORING}


def log_queued(submission_id: uuid.UUID) -> None:
    """Write the line of a job the queue took."""
    _log.info("iaaJob=%s outcome=queued", submission_id)


def log_unqueued(submission_id: uuid.UUID, cause: Exception, unwritten: Exception | None) -> None:
    """Write the line of a job the queue did not take.

    Args:
        submission_id: The job.
        cause: What the queue raised.
        unwritten: What the database raised when the job could not be failed either.
    """
    _log.log(
        logging.WARNING if unwritten is None else logging.ERROR,
        "iaaJob=%s outcome=queue_unavailable reason=%s excType=%s",
        submission_id,
        QUEUE_UNAVAILABLE if unwritten is None else NOT_RECORDED,
        exc_type_name(unwritten or cause),
    )


class IaaScheduleService:
    """The three calls the flow that ends a dry run makes.

    Args:
        db: The request's session. ``request`` and ``retry`` write in its open transaction;
            ``dispatch`` needs that transaction committed.
        celery_app: The app the task is published through; when ``task_always_eager`` is on
            (Lite tier only) the task runs in a worker thread of this process.
        clock: The current UTC time.
    """

    def __init__(self, db: AsyncSession, celery_app: Celery, *, clock: Clock = utc_now) -> None:
        self._db = db
        self._celery = celery_app
        self._clock = clock
        self._jobs = AsyncIaaJobRepository(db)

    async def request(
        self, task_id: uuid.UUID, round_id: uuid.UUID, membership_id: uuid.UUID
    ) -> IaaTicket:
        """Create the round's first job, or return it when it exists; does not commit.

        Args:
            task_id: The task.
            round_id: A round of the task whose end the caller has already written in this
                transaction.
            membership_id: The member who completed the last finishing action.

        Returns:
            The job to hand to ``dispatch`` after the commit.

        Raises:
            ValueError: The task has no such round, it has no dry run, or it has not ended;
                a programming error of the caller.
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        found = await self._jobs.dry_run_of(task_id, round_id)
        if found is None or found.ended_at is None:
            raise ValueError("the IAA can only be requested for an ended round of the task")
        return await self._add_job(found.round, membership_id, attempt=1)

    async def retry(self, task_id: uuid.UUID, membership_id: uuid.UUID) -> IaaTicket | None:
        """Queue the task's latest ended round again when its IAA failed; does not commit.

        Args:
            task_id: The task; its status is neither read nor changed.
            membership_id: The project leader who pressed retry.

        Returns:
            The new job to hand to ``dispatch`` after the commit, or ``None`` when there is
            nothing to retry: no ended round, or the latest one is not failed (any more).

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        latest = await self._jobs.latest_ended_round(task_id)
        if latest is None:
            return None
        if not await self._jobs.requeue_failed_round(latest.round.trial_round_id):
            return None
        attempt = await self._jobs.next_attempt(latest.round.task_run_id)
        return await self._add_job(latest.round, membership_id, attempt=attempt)

    async def dispatch(self, ticket: IaaTicket) -> IaaDispatchStatus:
        """Send a created job to the ``scoring`` queue; call it after the commit.

        Queue and database failures are logged and returned, not raised: the caller is an
        automatic transition that has already been committed.

        Side effects:
            When the queue refuses the message, fails the job and its round in a short
            transaction of its own, unless a worker has already taken the job. When that
            write fails too, writes one ``ERROR`` line and leaves the job to the daily
            clean-up. In-process, the round has been computed or failed on return.

        Args:
            ticket: What ``request`` or ``retry`` returned.

        Returns:
            ``QUEUED``, ``ALREADY_REQUESTED`` (nothing was sent) or ``QUEUE_UNAVAILABLE``.
        """
        if not ticket.created:
            return IaaDispatchStatus.ALREADY_REQUESTED
        task = self._celery.tasks[COMPUTE_ROUND_IAA_TASK]
        options = job_message(ticket.submission_id)
        try:
            if self._celery.conf.task_always_eager:
                # The eager task blocks on the database; keep it off the event loop.
                await asyncio.to_thread(task.apply_async, **options)
            else:
                task.apply_async(**options)
        except QUEUE_ERRORS as error:
            await self._fail_unqueued(ticket.submission_id, error)
            return IaaDispatchStatus.QUEUE_UNAVAILABLE
        log_queued(ticket.submission_id)
        return IaaDispatchStatus.QUEUED

    async def _add_job(
        self, trial_round: IaaRound, membership_id: uuid.UUID, *, attempt: int
    ) -> IaaTicket:
        return await self._jobs.add_job(new_job(trial_round, membership_id, attempt, self._clock()))

    async def _fail_unqueued(self, submission_id: uuid.UUID, cause: Exception) -> None:
        """Fail a job no worker has taken; a job already running did reach the queue."""
        unwritten: Exception | None = None
        try:
            await self._jobs.fail_job(submission_id, ("pending",), QUEUE_UNAVAILABLE, self._clock())
            await self._db.commit()
        except DATABASE_ERRORS as error:
            await self._db.rollback()
            unwritten = error
        log_unqueued(submission_id, cause, unwritten)
