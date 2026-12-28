"""The Celery worker's and the beat scheduler's assembly point, the counterpart of ``app.main``.

Run the worker with ``celery -A app.worker worker -Q default,scoring`` and the daily
scheduler with ``celery -A app.worker beat --schedule <state file>``. Importing this module
reads ``WorkerSettings`` from the environment (``load_settings``), so both need the
database, queue, mail, ``LOG_LEVEL`` and ``DAILY_JOBS_UTC_TIME`` settings only, never
``CORS_ALLOWED_ORIGINS``, ``AUTH_SECRET`` or ``DATASET_DIGEST_KEY``; an invalid environment
stops them with a ``ConfigError`` that names the variable. Task modules are listed in ``include`` as
strings, so ``app.core`` never imports a task. Like ``app.main`` it is checked by every
entry contract, so it never imports an entry's third-party package itself.

A feature registers a daily job in two places here, and nowhere else: its task module in
``TASK_MODULES`` and one ``DailyJob`` in ``DAILY_JOBS``. The task is named by string, so
this module never imports a business module. Every daily job takes no argument, is
idempotent, sets ``ignore_result=True`` and ends within 300 seconds.

A feature that stores which sign-in session something was done in registers a source in
``SESSION_REFERENCE_SOURCES``, also by string, so the daily purge keeps those sessions.
"""

from app.core.celery_app import LabelSuiteCelery, create_celery_app
from app.core.clock import utc_now
from app.core.config import WorkerSettings, load_settings
from app.scheduler.beat import LabelSuiteScheduler
from app.scheduler.jobs import DailyJob, build_beat_schedule
from app.scheduler.observability import install_daily_job_log

__all__ = ["DAILY_JOBS", "SESSION_REFERENCE_SOURCES", "TASK_MODULES", "celery_app"]

TASK_MODULES = [
    "app.mail.tasks",
    "app.scheduler.tasks",
    "app.modules.account.tasks",
    "app.modules.task.tasks",
    "app.modules.dataset.tasks",
]
"""Modules whose tasks this worker runs; a new task module is registered here."""

DAILY_JOBS: tuple[DailyJob, ...] = (
    DailyJob(name="daily_heartbeat", task="app.scheduler.tasks.daily_heartbeat"),
    DailyJob(name="purge_login_sessions", task="app.modules.account.tasks.purge_login_sessions"),
    DailyJob(name="purge_refresh_tokens", task="app.modules.account.tasks.purge_refresh_tokens"),
    DailyJob(
        name="purge_registration_requests",
        task="app.modules.account.tasks.purge_registration_requests",
    ),
    DailyJob(
        name="purge_password_reset_requests",
        task="app.modules.account.tasks.purge_password_reset_requests",
    ),
    DailyJob(
        name="purge_email_change_requests",
        task="app.modules.account.tasks.purge_email_change_requests",
    ),
    DailyJob(
        name="reclaim_avatar_files",
        task="app.modules.account.tasks.reclaim_avatar_files",
    ),
    DailyJob(
        name="purge_audit_personal_data",
        task="app.scheduler.tasks.purge_audit_personal_data",
    ),
    DailyJob(name="fail_overdue_iaa_jobs", task="app.modules.task.tasks.fail_overdue_iaa_jobs"),
    DailyJob(
        name="assign_all_waiting_reviews",
        task="app.modules.task.tasks.assign_all_waiting_reviews",
    ),
    DailyJob(
        name="requeue_stand_in_iaa_rounds",
        task="app.modules.task.tasks.requeue_stand_in_iaa_rounds",
    ),
    DailyJob(
        name="sweep_orphan_dataset_files",
        task="app.modules.dataset.tasks.sweep_orphan_dataset_files",
    ),
    DailyJob(
        name="purge_unused_search_texts",
        task="app.modules.task.tasks.purge_unused_search_texts",
    ),
    DailyJob(
        name="remove_replaced_datasets",
        task="app.modules.task.tasks.remove_replaced_datasets",
    ),
    DailyJob(name="clean_up_task_exports", task="app.modules.task.tasks.clean_up_task_exports"),
)
"""The daily jobs beat triggers at ``DAILY_JOBS_UTC_TIME``, in registration order."""

SESSION_REFERENCE_SOURCES: tuple[str, ...] = (
    "app.modules.task.service.history_session_references:HistorySessionReferences",
)
"""What may refer to a sign-in session; ``purge_login_sessions`` loads each and asks them all.

Import-linter does not see these strings; ``tests/unit/test_worker_assembly.py`` loads them.
"""

_settings = load_settings(WorkerSettings)
celery_app: LabelSuiteCelery = create_celery_app(_settings)
celery_app.conf.include = TASK_MODULES
celery_app.conf.session_reference_sources = SESSION_REFERENCE_SOURCES
celery_app.conf.beat_schedule = build_beat_schedule(
    DAILY_JOBS, _settings.daily_jobs_utc_time, utc_now
)
celery_app.conf.beat_scheduler = LabelSuiteScheduler
install_daily_job_log(DAILY_JOBS)
