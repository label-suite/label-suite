"""A task module standing in for a feature that registers its own daily job (design D3).

The worker-assembly probe adds this module to ``include`` and one ``DailyJob`` for its task,
without touching ``app/scheduler/``, to show a registration needs nothing else.
"""

import logging

from celery import shared_task

__all__ = ["FAILING_TASK_NAME", "PROBE_TASK_NAME", "failing_job", "probe_job"]

PROBE_TASK_NAME = "tests.support.daily_jobs.probe_job"


@shared_task(name=PROBE_TASK_NAME, ignore_result=True)
def probe_job() -> None:
    """Write one line; takes no argument and stores no result, like any daily job."""
    logging.getLogger("tests.daily_jobs").info("probe_job ran")


FAILING_TASK_NAME = "tests.support.daily_jobs.failing_job"


@shared_task(name=FAILING_TASK_NAME, ignore_result=True)
def failing_job() -> None:
    """Always fail with a permanent error whose message must never reach the output."""
    raise RuntimeError("CANARY-failing")
