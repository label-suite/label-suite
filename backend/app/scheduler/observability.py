"""Fixed-field log lines for registered daily jobs, and a filter on Celery's own records (D8).

``install_daily_job_log`` connects to Celery's ``task_prerun``, ``task_success``,
``task_retry`` and ``task_failure`` signals and, for registered daily jobs only, writes:

- ``INFO`` ``dailyJob=<name> outcome=started``;
- ``INFO`` ``dailyJob=<name> outcome=succeeded durationMs=<int>``;
- ``WARNING`` ``dailyJob=<name> outcome=retry attempt=<int>``;
- ``ERROR`` ``dailyJob=<name> outcome=failed attempts=<int> excType=<module.Class>``.

A job writes none of these itself. No line holds the task's arguments, its result, a
setting or a traceback (security-agent-rules S9).

It also hangs one filter on the ``celery.app.trace`` and ``celery.beat`` loggers. Celery
writes a daily job's failure (``raised unexpected: <repr>`` with the traceback attached),
its retry (``retry: <reason>``) and beat's publish failure (``Message Error: <exc>`` with
the stack and the traceback) itself; the filter rewrites each of those records so that
only the exception type is left, and drops the attached exception info. On ``celery.beat``
it does the same for every record that carries an exception, attached or as an argument,
such as ``beat: Connection error: <exc>`` (whose text names the broker host and port)
and ``beat raised exception``. Celery's
success record of a daily job keeps its runtime but loses the return value. Celery's records
for other tasks are left as they are. Every entry beat publishes is a daily job, so every
``Message Error`` record is rewritten.
"""

import logging
import threading
import time
from collections.abc import Mapping, Sequence
from typing import Any

from celery import signals

from app.scheduler.jobs import DailyJob

__all__ = ["LOGGER_NAME", "install_daily_job_log"]

LOGGER_NAME = "app.scheduler"
"""The logger every ``dailyJob=`` line and the scheduler's start-up line are written to."""

_FILTERED_LOGGERS = ("celery.app.trace", "celery.beat")
_RECEIVER_ID = "label-suite-daily-job-log"
_BEAT_FAILURES = ("Message Error", "beat: Connection error", "beat raised exception")
_NO_TYPE = "-"

_log = logging.getLogger(LOGGER_NAME)


def _type_name(exc_type: type[BaseException] | None) -> str:
    return f"{exc_type.__module__}.{exc_type.__qualname__}" if exc_type else _NO_TYPE


def _attempt(task: Any) -> int:
    retries = getattr(getattr(task, "request", None), "retries", None)
    return (retries or 0) + 1


class _DailyJobLog:
    """The signal receivers and the log filter for one registration list."""

    def __init__(self, jobs: Sequence[DailyJob]) -> None:
        self.names: Mapping[str, str] = {job.task: job.name for job in jobs}
        self.started: dict[str, float] = {}
        # Celery sends the retry or failure signal and then writes its own record in the
        # same thread, so only the latest (task id, exception type) pair is ever needed.
        self.last_exc = threading.local()

    def _job(self, task: Any) -> str | None:
        return self.names.get(getattr(task, "name", None) or "")

    def on_prerun(self, sender: Any = None, task_id: str | None = None, **_: Any) -> None:
        name = self._job(sender)
        if name is None:
            return
        if task_id is not None:
            self.started[task_id] = time.perf_counter()
        _log.info("dailyJob=%s outcome=started", name)

    def on_success(self, sender: Any = None, **_: Any) -> None:
        name = self._job(sender)
        if name is None:
            return
        task_id = getattr(getattr(sender, "request", None), "id", None)
        began = self.started.pop(task_id, None) if task_id else None
        duration = round((time.perf_counter() - began) * 1000) if began is not None else 0
        _log.info("dailyJob=%s outcome=succeeded durationMs=%d", name, duration)

    def on_retry(
        self, sender: Any = None, request: Any = None, reason: Any = None, **_: Any
    ) -> None:
        name = self._job(sender)
        if name is None:
            return
        task_id = getattr(request, "id", None)
        if task_id:
            self.started.pop(task_id, None)
            cause = getattr(reason, "exc", None)
            self.last_exc.pair = (task_id, _type_name(type(cause) if cause is not None else None))
        attempt = (getattr(request, "retries", 0) or 0) + 1
        _log.warning("dailyJob=%s outcome=retry attempt=%d", name, attempt)

    def on_failure(
        self,
        sender: Any = None,
        task_id: str | None = None,
        exception: BaseException | None = None,
        **_: Any,
    ) -> None:
        name = self._job(sender)
        if name is None:
            return
        exc_type = _type_name(type(exception) if exception is not None else None)
        if task_id:
            self.started.pop(task_id, None)
            self.last_exc.pair = (task_id, exc_type)
        _log.error(
            "dailyJob=%s outcome=failed attempts=%d excType=%s", name, _attempt(sender), exc_type
        )

    def filter(self, record: logging.LogRecord) -> bool:
        """Rewrite Celery's record of a daily job to hold only the exception type; keep it."""
        if record.name == "celery.beat":
            self._filter_beat(record)
            return True
        context = record.args
        if not isinstance(context, Mapping) or context.get("name") not in self.names:
            return True
        if "exc" not in context:
            # The success record: keep it, without the task's return value.
            if "return_value" in context:
                runtime = context.get("runtime", _NO_TYPE)
                self._rewrite(
                    record, f"Task {context['name']}[{context.get('id')}] succeeded in {runtime}s"
                )
            return True
        task_id = str(context.get("id", _NO_TYPE))
        stashed_id, exc_type = getattr(self.last_exc, "pair", (None, None))
        if stashed_id != task_id or exc_type is None:
            exc_type = _type_name(record.exc_info[0] if record.exc_info else None)
        what = context.get("description", "retry")
        self._rewrite(record, f"Task {context['name']}[{task_id}] {what}: excType={exc_type}")
        return True

    def _filter_beat(self, record: logging.LogRecord) -> None:
        """Reduce a beat record that carries an exception to its label and the exception type.

        Beat's records carry the exception either attached (``exc_info``) or as a format
        argument (``beat: Connection error: <exc>``, whose text names the broker host and
        port). The label is the message up to its first placeholder.
        """
        message = record.msg if isinstance(record.msg, str) else ""
        args = record.args if isinstance(record.args, tuple) else ()
        argument = next((arg for arg in args if isinstance(arg, BaseException)), None)
        if not record.exc_info and argument is None and not message.startswith(_BEAT_FAILURES):
            return
        if record.exc_info and record.exc_info[0] is not None:
            exc_type: type[BaseException] | None = record.exc_info[0]
        else:
            exc_type = type(argument) if argument is not None else None
        label = message.split("%", 1)[0].rstrip(" :.\n") or "beat"
        self._rewrite(record, f"{label}: excType={_type_name(exc_type)}")

    @staticmethod
    def _rewrite(record: logging.LogRecord, message: str) -> None:
        record.msg = message
        record.args = None
        record.exc_info = None
        record.exc_text = None
        record.stack_info = None
        if hasattr(record, "data"):
            record.data = {}


class _CeleryRecordFilter(logging.Filter):
    """The filter object hung on Celery's loggers; delegates to the installed ``_DailyJobLog``."""

    def __init__(self, owner: _DailyJobLog) -> None:
        super().__init__()
        self.owner = owner

    def filter(self, record: logging.LogRecord) -> bool:
        return self.owner.filter(record)


def install_daily_job_log(jobs: Sequence[DailyJob]) -> None:
    """Log every registered daily job's outcome and strip exception text from Celery's records.

    Args:
        jobs: The registered daily jobs (``DAILY_JOBS``); a job is recognised by its
            ``task`` name and logged under its ``name``.

    Side effects:
        Connects one receiver each to Celery's process-wide ``task_prerun``,
        ``task_success``, ``task_retry`` and ``task_failure`` signals and hangs one
        filter on the ``celery.app.trace`` and ``celery.beat`` loggers. A later call
        replaces both, so only the most recent registration list is in effect.
    """
    owner = _DailyJobLog(jobs)
    for signal, receiver in (
        (signals.task_prerun, owner.on_prerun),
        (signals.task_success, owner.on_success),
        (signals.task_retry, owner.on_retry),
        (signals.task_failure, owner.on_failure),
    ):
        signal.disconnect(dispatch_uid=_RECEIVER_ID)
        signal.connect(receiver, weak=False, dispatch_uid=_RECEIVER_ID)
    for logger_name in _FILTERED_LOGGERS:
        logger = logging.getLogger(logger_name)
        for existing in [f for f in logger.filters if isinstance(f, _CeleryRecordFilter)]:
            logger.removeFilter(existing)
        logger.addFilter(_CeleryRecordFilter(owner))
