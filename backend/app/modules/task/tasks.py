"""The task module's background work: computing a trial round's IAA (design D8), clearing up.

``compute_round_iaa`` runs on the ``scoring`` queue and takes only the job's id. It opens
the sessions, retries and logs; what a job may do to its round is decided by
``IaaComputationService``. A transient failure is retried after 60, 180 and 540 seconds
with the job still running; a permanent failure, exhausted retries or a retry the queue
would not take fail the job and its round at once. Every session is closed before the retry
is sent: in-process, the next attempt runs inside that call and would otherwise wait for
its own SQLite write lock.

``fail_overdue_iaa_jobs`` is a daily job of ``app.worker``: no argument, no result, no
retry. It ends the jobs nothing else can end, and the next day's run carries on.
``purge_unused_search_texts`` is another one: it deletes what no list is searched by any more
(annotator-list-view D4) and writes ``searchTextPurge`` with a count to a logger of its own.

``remove_replaced_dataset`` is sent after a change of a draft's files and deletes the content of
the version before it, when no run used that one; ``remove_replaced_datasets`` is the daily job
that does the same for whatever was left (#1295). Neither retries: the daily job does it again.
They write ``datasetRemoval`` with the version and ``datasetRemovalSweep`` with three counts.

Every other line goes to ``app.modules.task.iaa`` and holds only ``iaaJob``, ``outcome``,
``attempt``, ``reason`` (a code) and ``excType``: never a task, a member, an answer, the
config, a value or an exception's text (Hard Rule 6; security-agent-rules S9). The daily
job writes ``iaaOverdue`` with two counts instead.
"""

import logging
import uuid
from typing import Any

from celery import Task, shared_task
from celery.exceptions import Reject, SoftTimeLimitExceeded
from sqlalchemy.exc import SQLAlchemyError

from app.core.celery_app import settings_of, worker_session
from app.core.upload_storage import UploadStorage
from app.modules.task.iaa_calculation import (
    COMPUTE_ROUND_IAA_TASK,
    IAA_LOGGER_NAME,
    NOT_RECORDED,
    QUEUE_UNAVAILABLE,
    RETRIES_EXHAUSTED,
    PermanentIaaError,
    TransientIaaError,
    exc_type_name,
)
from app.modules.task.iaa_calculators import IaaCalculatorSelector, selector_for
from app.modules.task.service import (
    REMOVAL_ERRORS,
    REMOVAL_LOGGER_NAME,
    REMOVE_REPLACED_DATASET_TASK,
    DatasetRemovalService,
    IaaComputationService,
    IaaOverdueService,
    RemovalOutcome,
    RemovalResult,
    RemovalSweepOutcome,
    UnusedSearchTexts,
    removal_reason,
)

__all__ = [
    "FAIL_OVERDUE_IAA_JOBS_TASK",
    "MAX_RETRIES",
    "PURGE_UNUSED_SEARCH_TEXTS_TASK",
    "REMOVE_REPLACED_DATASETS_TASK",
    "RETRY_COUNTDOWNS",
    "SOFT_TIME_LIMIT_SECONDS",
    "TIME_LIMIT_SECONDS",
    "compute_round_iaa",
    "fail_overdue_iaa_jobs",
    "purge_unused_search_texts",
    "removal_line",
    "removal_sweep_line",
    "remove_replaced_dataset",
    "remove_replaced_datasets",
]

FAIL_OVERDUE_IAA_JOBS_TASK = "app.modules.task.tasks.fail_overdue_iaa_jobs"
"""The registered name of the daily clean-up."""

PURGE_UNUSED_SEARCH_TEXTS_TASK = "app.modules.task.tasks.purge_unused_search_texts"
"""The registered name of the daily deletion of unused search texts."""

REMOVE_REPLACED_DATASETS_TASK = "app.modules.task.tasks.remove_replaced_datasets"
"""The registered name of the daily deletion of what replaced dataset versions held."""

RETRY_COUNTDOWNS = (60, 180, 540)
"""Seconds before the first, second and third retry (backend-agent-rules B9)."""

MAX_RETRIES = len(RETRY_COUNTDOWNS)
"""Retries after the first attempt; at most four attempts in all."""

SOFT_TIME_LIMIT_SECONDS = 270
TIME_LIMIT_SECONDS = 300

_WRITE_ERRORS = (SQLAlchemyError, OSError, TimeoutError, SoftTimeLimitExceeded)

_log = logging.getLogger(IAA_LOGGER_NAME)
_search_text_log = logging.getLogger("app.modules.task.search_texts")
_removal_log = logging.getLogger(REMOVAL_LOGGER_NAME)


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
        exc_type_name(cause),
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
        code, cause = NOT_RECORDED, error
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
        exc_type_name(cause),
    )


@shared_task(bind=True, name=FAIL_OVERDUE_IAA_JOBS_TASK, ignore_result=True, max_retries=0)
def fail_overdue_iaa_jobs(self: Task[Any, Any]) -> None:
    """Fail the IAA jobs that have not ended an hour after they were created.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The overdue jobs could not be read.
    """
    with worker_session(self.app) as db:
        outcome = IaaOverdueService(db).run()
    _log.info(
        "iaaOverdue failed=%d complete=%s", outcome.failed, "true" if outcome.complete else "false"
    )


@shared_task(bind=True, name=PURGE_UNUSED_SEARCH_TEXTS_TASK, ignore_result=True, max_retries=0)
def purge_unused_search_texts(self: Task[Any, Any]) -> None:
    """Delete the search texts of the configuration versions no list is searched under.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The database failed; the next run carries on.
    """
    with worker_session(self.app) as db:
        outcome = UnusedSearchTexts(db).purge()
    _search_text_log.info(
        "searchTextPurge deleted=%d complete=%s",
        outcome.deleted,
        "true" if outcome.complete else "false",
    )


def removal_line(version_id: uuid.UUID, outcome: RemovalOutcome) -> str:
    """Return the fixed log line of one deletion; ``files`` only when something was deleted."""
    line = f"datasetRemoval version={version_id} outcome={outcome.result.value}"
    return f"{line} files={outcome.files}" if outcome.result is RemovalResult.DELETED else line


def removal_sweep_line(outcome: RemovalSweepOutcome) -> str:
    """Return the fixed, count-only log line of a daily run."""
    return (
        f"datasetRemovalSweep deleted={outcome.deleted} kept={outcome.kept} "
        f"failed={outcome.failed} complete={'true' if outcome.complete else 'false'}"
    )


def _storage(task: Task[Any, Any]) -> UploadStorage:
    settings = settings_of(task.app)
    if settings is None:
        raise RuntimeError("worker_settings_missing")
    return UploadStorage(settings.upload_storage_root)


@shared_task(
    bind=True,
    name=REMOVE_REPLACED_DATASET_TASK,
    ignore_result=True,
    max_retries=0,
    soft_time_limit=SOFT_TIME_LIMIT_SECONDS,
    time_limit=TIME_LIMIT_SECONDS,
)
def remove_replaced_dataset(self: Task[Any, Any], version_id: str) -> None:
    """Delete the content of a version whose task got other files, if no run used it.

    A failure is one log line and no more: nobody waits for this, the version stays sealed and
    the daily run does it again.

    Args:
        self: The bound task.
        version_id: The version's UUID; the message holds nothing else, and it is not trusted.

    Raises:
        RuntimeError: The worker was assembled without validated settings.
        ValueError: ``version_id`` is not a UUID; the service only sends one.
    """
    version = uuid.UUID(version_id)
    storage = _storage(self)
    try:
        with worker_session(self.app) as db:
            outcome = DatasetRemovalService(db, storage).remove(version)
    except REMOVAL_ERRORS as error:
        _removal_log.warning(
            "datasetRemoval version=%s outcome=failed reason=%s excType=%s",
            version,
            removal_reason(error),
            exc_type_name(error),
        )
        return
    _removal_log.info(removal_line(version, outcome))


@shared_task(bind=True, name=REMOVE_REPLACED_DATASETS_TASK, ignore_result=True, max_retries=0)
def remove_replaced_datasets(self: Task[Any, Any]) -> None:
    """Delete the content of every replaced version no run used that still has any.

    Raises:
        RuntimeError: The worker was assembled without validated settings.
        sqlalchemy.exc.SQLAlchemyError: The versions could not be listed.
    """
    storage = _storage(self)
    with worker_session(self.app) as db:
        outcome = DatasetRemovalService(db, storage).sweep(uuid.uuid4())
    level = logging.WARNING if outcome.failed else logging.INFO
    _removal_log.log(level, removal_sweep_line(outcome))
