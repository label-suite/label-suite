"""``daily_heartbeat``: the demonstration daily job (daily-scheduler design D8).

Registered in ``app.worker``'s ``DAILY_JOBS``, it proves once a day that the chain
"beat publishes, Redis holds, the worker runs" works: each run writes one ``INFO`` line.
It takes no argument, opens no database connection, reads no business data, never
retries and stores no result. Running it twice the same day is harmless (idempotent).
"""

import logging

from celery import shared_task

from app.scheduler.observability import LOGGER_NAME

__all__ = ["DAILY_HEARTBEAT_TASK_NAME", "daily_heartbeat"]

DAILY_HEARTBEAT_TASK_NAME = "app.scheduler.tasks.daily_heartbeat"
"""The registered name of ``daily_heartbeat``."""

_log = logging.getLogger(LOGGER_NAME)


@shared_task(name=DAILY_HEARTBEAT_TASK_NAME, ignore_result=True, max_retries=0)
def daily_heartbeat() -> None:
    """Write ``dailyJob=daily_heartbeat outcome=alive`` at ``INFO``; nothing else."""
    _log.info("dailyJob=daily_heartbeat outcome=alive")
