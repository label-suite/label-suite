"""The daily jobs of the shared infrastructure, registered in ``app.worker``'s ``DAILY_JOBS``.

``daily_heartbeat`` is the demonstration job (daily-scheduler design D8): it proves once
a day that the chain "beat publishes, Redis holds, the worker runs" works by writing one
``INFO`` line, and opens no database connection.

``purge_audit_personal_data`` clears the audit log's personal data written 13 calendar
months ago or earlier (spec ``audit-log``) through ``app.core.audit_retention``. Its one
``INFO`` line holds counts only, never a record ID, an account or a value.

Both take no argument, never retry, store no result and are idempotent. This module
imports ``app.core`` only, never a business module.
"""

import logging
from typing import Any

from celery import Task, shared_task

from app.core.audit_retention import AuditPersonalDataPurge
from app.core.celery_app import worker_session
from app.scheduler.observability import LOGGER_NAME

__all__ = [
    "DAILY_HEARTBEAT_TASK_NAME",
    "PURGE_AUDIT_PERSONAL_DATA_TASK_NAME",
    "daily_heartbeat",
    "purge_audit_personal_data",
]

DAILY_HEARTBEAT_TASK_NAME = "app.scheduler.tasks.daily_heartbeat"
"""The registered name of ``daily_heartbeat``."""

PURGE_AUDIT_PERSONAL_DATA_TASK_NAME = "app.scheduler.tasks.purge_audit_personal_data"
"""The registered name of ``purge_audit_personal_data``."""

_log = logging.getLogger(LOGGER_NAME)


@shared_task(name=DAILY_HEARTBEAT_TASK_NAME, ignore_result=True, max_retries=0)
def daily_heartbeat() -> None:
    """Write ``dailyJob=daily_heartbeat outcome=alive`` at ``INFO``; nothing else."""
    _log.info("dailyJob=daily_heartbeat outcome=alive")


@shared_task(bind=True, name=PURGE_AUDIT_PERSONAL_DATA_TASK_NAME, ignore_result=True, max_retries=0)
def purge_audit_personal_data(self: Task[Any, Any]) -> None:
    """Clear audit personal data past its 13 months, then log the counts at ``INFO``.

    The line is ``auditRetention=personal_data cleared=<n> batches=<n>
    complete=<true|false>``. A failure is not caught: ``worker_session`` rolls the batch
    in flight back, the batches already committed stay cleared, and the next day's run
    carries on.
    """
    with worker_session(self.app) as db:
        outcome = AuditPersonalDataPurge(db).run()
    _log.info(
        "auditRetention=personal_data cleared=%d batches=%d complete=%s",
        outcome.cleared,
        outcome.batches,
        "true" if outcome.complete else "false",
    )
