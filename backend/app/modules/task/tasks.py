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
``requeue_stand_in_iaa_rounds`` is another: once the stand-in is off it sends the rounds the
stand-in computed again, in process one round a run.
``purge_unused_search_texts`` is another one: it deletes what no list is searched by any more
(annotator-list-view D4) and writes ``searchTextPurge`` with a count to a logger of its own.
``clean_up_task_exports`` is one as well: it ends overdue exports and deletes what is kept no longer
(export-files), and writes ``exportCleanup`` with its counts.

``assign_waiting_reviews`` follows every first submission, after its response, and hands out the
reviews of its run that nobody has; ``assign_all_waiting_reviews`` is the daily job that does so
for every task. Both take no more than two identifiers, look again at what is running, can be
repeated and are not retried: whoever comes next catches up (``service/review_backlog.py``). They
write to a logger of their own as well.

``remove_replaced_dataset`` is sent after a change of a draft's files and deletes the content of
the version before it, when no run used that one; ``remove_replaced_datasets`` is the daily job
that does the same for whatever was left (#1295). Neither retries: the daily job does it again.
They write ``datasetRemoval`` with the version and ``datasetRemovalSweep`` with three counts.

Every other line goes to ``app.modules.task.iaa`` and holds only ``iaaJob``, ``outcome``,
``attempt``, ``reason`` (a code) and ``excType``: never a task, a member, an answer, the
config, a value or an exception's text (Hard Rule 6; security-agent-rules S9). The daily
jobs end with ``iaaOverdue`` or ``iaaRecompute`` and two counts.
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
    ATTEMPT_LIMIT,
    COMPUTE_ROUND_IAA_TASK,
    IAA_LOGGER_NAME,
    NOT_RECORDED,
    QUEUE_UNAVAILABLE,
    RETRIES_EXHAUSTED,
    PermanentIaaError,
    TransientIaaError,
    exc_type_name,
)
from app.modules.task.service import (
    REMOVAL_ERRORS,
    REMOVAL_LOGGER_NAME,
    REMOVE_REPLACED_DATASET_TASK,
    DatasetRemovalService,
    ExportCleanupOutcome,
    IaaComputationService,
    IaaOverdueService,
    IaaRecomputeService,
    RemovalOutcome,
    RemovalResult,
    RemovalSweepOutcome,
    TaskExportCleanupService,
    UnusedSearchTexts,
    removal_reason,
    selector_for,
)
from app.modules.task.service.review_backlog import (
    ASSIGN_WAITING_REVIEWS_TASK,
    REVIEW_BACKLOG_LOGGER,
    ReviewBacklogService,
    ReviewRun,
)

__all__ = [
    "CLEAN_UP_TASK_EXPORTS_TASK",
    "ASSIGN_ALL_WAITING_REVIEWS_TASK",
    "FAIL_OVERDUE_IAA_JOBS_TASK",
    "MAX_RETRIES",
    "PURGE_UNUSED_SEARCH_TEXTS_TASK",
    "REMOVE_REPLACED_DATASETS_TASK",
    "REQUEUE_STAND_IN_IAA_ROUNDS_TASK",
    "RETRY_COUNTDOWNS",
    "SOFT_TIME_LIMIT_SECONDS",
    "TIME_LIMIT_SECONDS",
    "clean_up_task_exports",
    "assign_all_waiting_reviews",
    "assign_waiting_reviews",
    "compute_round_iaa",
    "fail_overdue_iaa_jobs",
    "requeue_stand_in_iaa_rounds",
    "purge_unused_search_texts",
    "removal_line",
    "removal_sweep_line",
    "remove_replaced_dataset",
    "remove_replaced_datasets",
]

FAIL_OVERDUE_IAA_JOBS_TASK = "app.modules.task.tasks.fail_overdue_iaa_jobs"
"""The registered name of the daily clean-up."""

ASSIGN_ALL_WAITING_REVIEWS_TASK = "app.modules.task.tasks.assign_all_waiting_reviews"
"""The registered name of the daily work that catches up with waiting reviews."""

REQUEUE_STAND_IN_IAA_ROUNDS_TASK = "app.modules.task.tasks.requeue_stand_in_iaa_rounds"
"""The registered name of the daily job that computes the rounds of the stand-in for real."""

PURGE_UNUSED_SEARCH_TEXTS_TASK = "app.modules.task.tasks.purge_unused_search_texts"
"""The registered name of the daily deletion of unused search texts."""

REMOVE_REPLACED_DATASETS_TASK = "app.modules.task.tasks.remove_replaced_datasets"
"""The registered name of the daily deletion of what replaced dataset versions held."""

CLEAN_UP_TASK_EXPORTS_TASK = "app.modules.task.tasks.clean_up_task_exports"
"""The registered name of the daily clean-up of the exports."""

RETRY_COUNTDOWNS = (60, 180, 540)
"""Seconds before the first, second and third retry (backend-agent-rules B9)."""

MAX_RETRIES = len(RETRY_COUNTDOWNS)
"""Retries after the first attempt; at most four attempts in all."""

SOFT_TIME_LIMIT_SECONDS = 270
TIME_LIMIT_SECONDS = int(ATTEMPT_LIMIT.total_seconds())

_WRITE_ERRORS = (SQLAlchemyError, OSError, TimeoutError, SoftTimeLimitExceeded)

_log = logging.getLogger(IAA_LOGGER_NAME)
_review_log = logging.getLogger(REVIEW_BACKLOG_LOGGER)
_search_text_log = logging.getLogger("app.modules.task.search_texts")
_removal_log = logging.getLogger(REMOVAL_LOGGER_NAME)
_export_log = logging.getLogger("app.modules.task.exports")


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
            service = IaaComputationService(db, selector)
            outcome = service.run(job_id, self.request.id, retries=self.request.retries)
    except PermanentIaaError as error:
        _fail(self, job_id, service, error.reason, "failed", error.__cause__)
        return
    except TransientIaaError as error:
        reason, cause = error.reason, error.__cause__
    else:
        _log.info("iaaJob=%s outcome=%s attempt=%d", job_id, outcome.value, attempt)
        return
    if self.request.retries >= MAX_RETRIES:
        _fail(self, job_id, service, RETRIES_EXHAUSTED, "failed", cause)
        return
    if _was_taken_over(self, job_id, service):
        _log.info("iaaJob=%s outcome=stale attempt=%d", job_id, attempt)
        return
    try:
        retry = self.retry(
            countdown=RETRY_COUNTDOWNS[self.request.retries], max_retries=MAX_RETRIES, throw=False
        )
    except Reject as rejected:
        # Celery drops the message when the retry cannot be published, so no later attempt
        # would ever end this job.
        publish_error = getattr(rejected, "reason", None)  # not in celery-types
        _fail(self, job_id, service, QUEUE_UNAVAILABLE, QUEUE_UNAVAILABLE, publish_error)
        return
    _log.warning(
        "iaaJob=%s outcome=retry attempt=%d reason=%s excType=%s",
        job_id,
        attempt,
        reason,
        exc_type_name(cause),
    )
    raise retry


def _was_taken_over(task: Task[Any, Any], job_id: uuid.UUID, ended: IaaComputationService) -> bool:
    """Return whether the job belongs to another attempt; no when the database cannot tell."""
    try:
        with worker_session(task.app) as db:
            return not ended.on(db).may_retry(job_id)
    except _WRITE_ERRORS:
        return False


def _fail(
    task: Task[Any, Any],
    job_id: uuid.UUID,
    ended: IaaComputationService,
    code: str,
    outcome: str,
    cause: BaseException | None,
) -> None:
    """Fail the job in a new session and write the one line that ends this attempt.

    ``ended`` is the service whose session is closed by now; its attempt may fail the job only
    while no other one has it.
    """
    attempt = task.request.retries + 1
    try:
        with worker_session(task.app) as db:
            recorded = ended.on(db).fail(job_id, code)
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


@shared_task(
    bind=True,
    ignore_result=True,
    name=ASSIGN_WAITING_REVIEWS_TASK,
    max_retries=0,
    soft_time_limit=SOFT_TIME_LIMIT_SECONDS,
    time_limit=TIME_LIMIT_SECONDS,
)
def assign_waiting_reviews(self: Task[Any, Any], task_id: str, run_id: str) -> None:
    """Hand out the reviews of a run that nobody has, when it is still in progress.

    Args:
        self: The bound task.
        task_id: The task's UUID.
        run_id: The UUID of the run that was submitted to.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The database failed; what was handed out before stands.
    """
    with worker_session(self.app) as db:
        run = ReviewRun(uuid.UUID(task_id), uuid.UUID(run_id))
        assigned = ReviewBacklogService(db).clear(run)
    _review_log.info("reviewBacklog outcome=done assigned=%d", assigned)


@shared_task(
    bind=True,
    ignore_result=True,
    name=ASSIGN_ALL_WAITING_REVIEWS_TASK,
    max_retries=0,
    soft_time_limit=SOFT_TIME_LIMIT_SECONDS,
    time_limit=TIME_LIMIT_SECONDS,
)
def assign_all_waiting_reviews(self: Task[Any, Any]) -> None:
    """Hand out the waiting reviews of every task, for the jobs that were lost.

    One pass is bounded; the next day goes on where it stopped.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The tasks could not be read.
    """
    with worker_session(self.app) as db:
        assigned = ReviewBacklogService(db).clear_all()
    _review_log.info("reviewBacklog outcome=done assigned=%d", assigned)


@shared_task(bind=True, name=REQUEUE_STAND_IN_IAA_ROUNDS_TASK, ignore_result=True, max_retries=0)
def requeue_stand_in_iaa_rounds(self: Task[Any, Any]) -> None:
    """Compute the rounds the stand-in computed again; nothing while it is on.

    Raises:
        RuntimeError: The worker was assembled without validated settings.
        sqlalchemy.exc.SQLAlchemyError: The rounds could not be read.
    """
    with worker_session(self.app) as db:
        outcome = IaaRecomputeService(db, self.app).run()
    _log.info(
        "iaaRecompute queued=%d complete=%s",
        outcome.queued,
        "true" if outcome.complete else "false",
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


def _export_line(outcome: ExportCleanupOutcome) -> str:
    """Return the clean-up's one line: counts, and nothing that tells an export or a task."""
    return (
        f"exportCleanup overdue={outcome.overdue} files={outcome.files}"
        f" records={outcome.records} orphans={outcome.orphans} failed={outcome.failed}"
        f" complete={'true' if outcome.complete else 'false'}"
    )


@shared_task(bind=True, name=CLEAN_UP_TASK_EXPORTS_TASK, ignore_result=True, max_retries=0)
def clean_up_task_exports(self: Task[Any, Any]) -> None:
    """End overdue exports and delete the files and records that are kept no longer.

    Raises:
        RuntimeError: The worker was assembled without validated settings.
        sqlalchemy.exc.SQLAlchemyError: The database failed one of the steps; the others were
            done and counted, and the next run carries on.
    """
    settings = settings_of(self.app)
    if settings is None:
        raise RuntimeError("worker_settings_missing")
    with worker_session(self.app) as db:
        outcome = TaskExportCleanupService(db, settings.upload_storage_root).run()
    _export_log.info(_export_line(outcome))
    if outcome.error is not None:
        raise outcome.error
