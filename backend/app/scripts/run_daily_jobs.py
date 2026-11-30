"""Trigger the registered daily jobs now (daily-scheduler design D9; api-contract §命令列).

Run it in a container with
``docker compose run --rm --no-deps backend python -m app.scripts.run_daily_jobs``, or
locally from ``backend/`` with
``uv run --env-file ../.env python -m app.scripts.run_daily_jobs``: ``WorkerSettings``
reads environment variables only, never the ``.env`` file. Add ``--job <name>`` to
trigger one registered job instead of all of them.

With ``CELERY_TASK_ALWAYS_EAGER=true`` the jobs run in this process, one after another;
otherwise each is queued on ``default`` with its own time limits and the worker runs it,
and the command does not wait. The command never records that it ran: beat's state is
untouched, and daily jobs are idempotent, so overlapping a scheduled run is harmless.

Nothing goes to standard output. The result is one log line on standard error:
``dailyJobsTriggered=<names> mode=queued|in_process``. Exit codes: ``0`` every job was
queued or ran successfully; ``1`` the queue was unreachable or an in-process job failed
(one ``ERROR`` line ``dailyJobsFailed=<names> reason=queue_unavailable|job_failed``);
``2`` an invalid setting, an unknown or badly shaped job name, or an unknown argument.
No output contains a setting's value, the name or argument the user typed, or a
traceback.
"""

import argparse
import logging
import sys
from collections.abc import Sequence
from typing import NoReturn

from kombu.exceptions import OperationalError

from app.core.celery_app import QUEUE_DEFAULT, LabelSuiteCelery, settings_of
from app.core.config import ConfigError
from app.core.log_config import configure_logging
from app.scheduler.jobs import DAILY_JOB_NAME, DailyJob

__all__ = ["EXIT_FAILED", "EXIT_OK", "EXIT_REFUSED", "main", "trigger"]

EXIT_OK = 0
EXIT_FAILED = 1
EXIT_REFUSED = 2
_PROG = "run_daily_jobs"

# A fixed name: run as ``python -m``, this module's __name__ is "__main__".
_log = logging.getLogger("app.scripts.run_daily_jobs")


class _Refused(Exception):
    """Invalid input or settings; the message is safe to print and holds no input."""


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> NoReturn:
        # argparse's own message quotes what was typed; say only what kind of error it was.
        raise _Refused("unknown or malformed arguments; the only option is --job <name>")


def _parse(argv: Sequence[str]) -> str | None:
    parser = _Parser(prog=_PROG, description="Trigger the registered daily jobs now.")
    parser.add_argument("--job", action="append", help="trigger only this registered daily job")
    jobs: list[str] | None = parser.parse_args(argv).job
    if jobs is None:
        return None
    if len(jobs) > 1:
        raise _Refused("--job may be given once")
    return jobs[0]


def _select(jobs: Sequence[DailyJob], only: str | None) -> list[DailyJob]:
    if only is None:
        return list(jobs)
    selected = [job for job in jobs if job.name == only] if DAILY_JOB_NAME.fullmatch(only) else []
    if not selected:
        registered = ",".join(job.name for job in jobs)
        raise _Refused(f"--job must name a registered daily job: {registered}")
    return selected


def trigger(app: LabelSuiteCelery, jobs: Sequence[DailyJob]) -> int:
    """Queue or run ``jobs`` now and write the result line.

    Args:
        app: The worker's Celery app; its eager setting decides between running in
            this process and queueing.
        jobs: The daily jobs to trigger, in registration order.

    Returns:
        ``EXIT_OK``, or ``EXIT_FAILED`` when the queue is unreachable or, in-process,
        any job failed.

    Side effects:
        Imports the registered task modules. In-process, runs each job (its own log
        lines follow); otherwise publishes one message per job on ``default`` with the
        job's ``soft_time_limit`` and ``time_limit``. Writes the result line or one
        ``ERROR`` line.
    """
    app.loader.import_default_modules()
    eager = bool(app.conf.task_always_eager)
    failed: list[str] = []
    for index, job in enumerate(jobs):
        try:
            result = app.tasks[job.task].apply_async(
                queue=QUEUE_DEFAULT,
                soft_time_limit=job.soft_time_limit,
                time_limit=job.time_limit,
            )
        except OperationalError:
            unsent = ",".join(rest.name for rest in jobs[index:])
            _log.error("dailyJobsFailed=%s reason=queue_unavailable", unsent)
            return EXIT_FAILED
        if eager and not result.successful():
            failed.append(job.name)
    if failed:
        _log.error("dailyJobsFailed=%s reason=job_failed", ",".join(failed))
        return EXIT_FAILED
    mode = "in_process" if eager else "queued"
    _log.info("dailyJobsTriggered=%s mode=%s", ",".join(job.name for job in jobs), mode)
    return EXIT_OK


def main(argv: Sequence[str] | None = None) -> int:
    """Entry point of ``python -m app.scripts.run_daily_jobs``; returns the exit code.

    Args:
        argv: The arguments after the program name; ``sys.argv[1:]`` when ``None``.

    Side effects:
        Imports ``app.worker``, which reads ``WorkerSettings`` from the environment and
        registers the daily jobs; configures logging from ``LOG_LEVEL``. A refusal is
        printed to standard error as one ``run_daily_jobs: <reason>`` line.
    """
    try:
        only = _parse(sys.argv[1:] if argv is None else argv)
        # Imported here, so an invalid environment is a refusal, not a traceback.
        from app import worker

        settings = settings_of(worker.celery_app)
        if settings is not None:
            configure_logging(settings)
        jobs = _select(worker.DAILY_JOBS, only)
    except (_Refused, ConfigError) as exc:
        print(f"{_PROG}: {exc}", file=sys.stderr)
        return EXIT_REFUSED
    return trigger(worker.celery_app, jobs)


if __name__ == "__main__":
    sys.exit(main())
