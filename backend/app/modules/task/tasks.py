"""The task module's background work: computing a trial round's IAA (design D8).

``compute_round_iaa`` runs on the ``scoring`` queue and takes only the job's id. It opens
the sessions, retries and logs; what a job may do to its round is decided by
``IaaComputationService``. A transient failure is retried after 60, 180 and 540 seconds
with the job still running; a permanent failure, exhausted retries or a retry the queue
would not take fail the job and its round at once. Every session is closed before the retry
is sent: in-process, the next attempt runs inside that call and would otherwise wait for
its own SQLite write lock.

Every line goes to ``app.modules.task.iaa`` and holds only ``iaaJob``, ``outcome``,
``attempt``, ``reason`` (a code) and ``excType``: never a task, a member, an answer, the
config, a value or an exception's text (Hard Rule 6; security-agent-rules S9).
"""

import logging
import uuid
from typing import Any

from celery import Task, shared_task
from celery.exceptions import Reject, SoftTimeLimitExceeded
from sqlalchemy.exc import SQLAlchemyError

from app.core.celery_app import settings_of, worker_session
from app.modules.task.iaa_calculation import (
    COMPUTE_ROUND_IAA_TASK,
    IAA_LOGGER_NAME,
    QUEUE_UNAVAILABLE,
    RETRIES_EXHAUSTED,
    PermanentIaaError,
    TransientIaaError,
)
from app.modules.task.iaa_calculators import IaaCalculatorSelector, selector_for
from app.modules.task.service import IaaComputationService

__all__ = [
    "MAX_RETRIES",
    "RETRY_COUNTDOWNS",
    "SOFT_TIME_LIMIT_SECONDS",
    "TIME_LIMIT_SECONDS",
    "compute_round_iaa",
]

RETRY_COUNTDOWNS = (60, 180, 540)
"""Seconds before the first, second and third retry (backend-agent-rules B9)."""

MAX_RETRIES = len(RETRY_COUNTDOWNS)
"""Retries after the first attempt; at most four attempts in all."""

SOFT_TIME_LIMIT_SECONDS = 270
TIME_LIMIT_SECONDS = 300

_NOT_RECORDED = "not_recorded"
"""The log reason when a failure could not be written; the daily clean-up ends the job."""

_WRITE_ERRORS = (SQLAlchemyError, OSError, TimeoutError, SoftTimeLimitExceeded)

_log = logging.getLogger(IAA_LOGGER_NAME)


def _type_name(error: BaseException | None) -> str:
    return "-" if error is None else f"{type(error).__module__}.{type(error).__qualname__}"


@shared_task(
    bind=True,
    ignore_result=True,
    name=COMPUTE_ROUND_IAA_TASK,
    max_retries=MAX_RETRIES,
    soft_time_limit=SOFT_TIME_LIMIT_SECONDS,
    time_limit=TIME_LIMIT_SECONDS,
)
def compute_round_iaa(self: Task[Any, Any], submission_id: str) -> None:
    """Compute the IAA of the round one job belongs to.

    Args:
        self: The bound task; ``self.request.retries`` counts the retries so far.
        submission_id: The job's UUID, also the message's id on the first publish.

    Raises:
        celery.exceptions.Retry: After a transient failure whose retry was sent.
        RuntimeError: The worker was assembled without validated settings.
        ValueError: ``submission_id`` is not a UUID; the service only sends one.
    """
    settings = settings_of(self.app)
    if settings is None:
        raise RuntimeError("compute_round_iaa needs configured worker settings")
    job_id = uuid.UUID(submission_id)
    attempt = self.request.retries + 1
    selector = selector_for(settings)
    try:
        with worker_session(self.app) as db:
            outcome = IaaComputationService(db, selector).run(job_id, self.request.id)
    except PermanentIaaError as error:
        _fail(self, job_id, selector, error.reason, "failed", error.__cause__)
        return
    except TransientIaaError as error:
        reason, cause = error.reason, error.__cause__
    else:
        _log.info("iaaJob=%s outcome=%s attempt=%d", job_id, outcome.value, attempt)
        return
    if self.request.retries >= MAX_RETRIES:
        _fail(self, job_id, selector, RETRIES_EXHAUSTED, "failed", cause)
        return
    try:
        retry = self.retry(
            countdown=RETRY_COUNTDOWNS[self.request.retries], max_retries=MAX_RETRIES, throw=False
        )
    except Reject as rejected:
        # Celery drops the message when the retry cannot be published, so no later attempt
        # would ever end this job.
        publish_error = getattr(rejected, "reason", None)  # not in celery-types
        _fail(self, job_id, selector, QUEUE_UNAVAILABLE, QUEUE_UNAVAILABLE, publish_error)
        return
    _log.warning(
        "iaaJob=%s outcome=retry attempt=%d reason=%s excType=%s",
        job_id,
        attempt,
        reason,
        _type_name(cause),
    )
    raise retry


def _fail(
    task: Task[Any, Any],
    job_id: uuid.UUID,
    selector: IaaCalculatorSelector,
    code: str,
    outcome: str,
    cause: BaseException | None,
) -> None:
    """Fail the job in a new session and write the one line that ends this attempt."""
    attempt = task.request.retries + 1
    try:
        with worker_session(task.app) as db:
            recorded = IaaComputationService(db, selector).fail(job_id, code)
    except _WRITE_ERRORS as error:
        code, cause = _NOT_RECORDED, error
    else:
        if not recorded:
            _log.info("iaaJob=%s outcome=stale attempt=%d", job_id, attempt)
            return
    _log.error(
        "iaaJob=%s outcome=%s attempt=%d reason=%s excType=%s",
        job_id,
        outcome,
        attempt,
        code,
        _type_name(cause),
    )
