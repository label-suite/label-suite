"""The daily-job registration record and the beat schedule built from it (design D5, D6).

A feature makes its task run once a day by adding one ``DailyJob`` to ``DAILY_JOBS`` in
``app.worker``; nothing here changes. ``build_beat_schedule`` turns that list and the
``DAILY_JOBS_UTC_TIME`` setting into Celery's ``beat_schedule``: one ``crontab`` per job
at the same UTC time, published on the ``default`` queue with no arguments and with the
job's time limits, and with no ``expires``, so a late trigger still runs.
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import time
from typing import Any

from celery.schedules import crontab

from app.core.celery_app import QUEUE_DEFAULT
from app.core.clock import Clock

__all__ = [
    "DAILY_JOB_NAME",
    "DEFAULT_SOFT_TIME_LIMIT",
    "MAX_TIME_LIMIT",
    "DailyJob",
    "build_beat_schedule",
]

DAILY_JOB_NAME = re.compile(r"[a-z][a-z0-9_]{0,63}", re.ASCII)
"""The shape of a daily job's name; matched with ``fullmatch``."""

DEFAULT_SOFT_TIME_LIMIT = 270
"""Seconds before a daily job gets ``SoftTimeLimitExceeded``, unless it registers less."""

MAX_TIME_LIMIT = 300
"""The longest hard time limit a daily job may register, in seconds (worker grace 330 s)."""


@dataclass(frozen=True)
class DailyJob:
    """One registered daily job.

    Attributes:
        name: The job's name in the schedule and in every ``dailyJob=`` log line;
            ``^[a-z][a-z0-9_]{0,63}$``.
        task: The registered Celery task name. The task takes no argument, is
            idempotent and sets ``ignore_result=True``.
        soft_time_limit: Seconds before ``SoftTimeLimitExceeded`` is raised in the task.
        time_limit: Seconds before the worker kills the task; at most 300.

    Raises:
        ValueError: On construction, when the name has the wrong shape, the task name
            is empty, a limit is not positive, the soft limit is not below the hard
            one, or the hard limit exceeds 300 seconds. The message names the field
            and, for a bad name, the name itself (a developer's constant, not input).
    """

    name: str
    task: str
    soft_time_limit: int = DEFAULT_SOFT_TIME_LIMIT
    time_limit: int = MAX_TIME_LIMIT

    def __post_init__(self) -> None:
        """Validate the record; see the class docstring for the rules."""
        if not DAILY_JOB_NAME.fullmatch(self.name):
            raise ValueError(f"daily job name {self.name!r} must match ^[a-z][a-z0-9_]{{0,63}}$")
        if not self.task:
            raise ValueError(f"daily job {self.name!r}: task must not be empty")
        if self.time_limit > MAX_TIME_LIMIT:
            raise ValueError(
                f"daily job {self.name!r}: time_limit must not exceed {MAX_TIME_LIMIT} seconds"
            )
        if not 0 < self.soft_time_limit < self.time_limit:
            raise ValueError(
                f"daily job {self.name!r}: soft_time_limit must be positive and below time_limit"
            )


def build_beat_schedule(
    jobs: Sequence[DailyJob], at: time, clock: Clock
) -> dict[str, dict[str, Any]]:
    """Return Celery's ``beat_schedule`` for ``jobs``, each triggered daily at ``at`` UTC.

    Args:
        jobs: The registered daily jobs, in registration order.
        at: The trigger time of day (``WorkerSettings.daily_jobs_utc_time``), read as UTC.
        clock: Where every ``crontab`` reads "now" (``utc_now``; a fake clock in tests).
            It must pickle by reference, because beat stores the schedule in a shelve.

    Returns:
        One entry per job, keyed by its name in registration order: the task name, a
        ``crontab(minute, hour, nowfun=clock)`` and the options ``queue="default"``,
        ``soft_time_limit`` and ``time_limit``. No arguments and no ``expires``.

    Raises:
        ValueError: When two jobs share a name; the message names it.
    """
    schedule: dict[str, dict[str, Any]] = {}
    for job in jobs:
        if job.name in schedule:
            raise ValueError(f"daily job name {job.name!r} is registered twice")
        schedule[job.name] = {
            "task": job.task,
            "schedule": crontab(minute=at.minute, hour=at.hour, nowfun=clock),
            "options": {
                "queue": QUEUE_DEFAULT,
                "soft_time_limit": job.soft_time_limit,
                "time_limit": job.time_limit,
            },
        }
    return schedule
