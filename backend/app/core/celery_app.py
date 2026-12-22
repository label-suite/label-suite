"""The Celery application factory shared by the worker and the API (design D5, D6, D10).

``create_celery_app`` turns ``WorkerSettings`` into a configured ``Celery`` instance.
It imports no task and no business module (``app.core`` never depends on modules):
the worker's assembly point, ``app.worker``, hands the task modules in with
``include``.

The configuration:

- two queues, ``default`` for chores such as mail and ``scoring`` for scoring work;
  ``default`` is the default queue;
- JSON is the only serializer and the only accepted content type, so a pickled
  message is refused instead of executed;
- results expire after a day; publishing gives up quickly when Redis is unreachable
  (2-second socket timeouts, at most two publish retries), so a caller waits seconds,
  not minutes;
- ``task_always_eager`` follows ``CELERY_TASK_ALWAYS_EAGER`` (the Lite tier only) and
  eager errors never propagate to the caller;
- the app runs on UTC (``timezone="UTC"``, ``enable_utc``), so a beat ``crontab`` reads
  ``DAILY_JOBS_UTC_TIME`` as UTC, and beat wakes at least once a minute
  (``beat_max_loop_interval``), which keeps its liveness file fresh; the beat schedule
  itself is handed in by ``app.worker``, like ``include``;
- Celery never installs its own log handlers: the ``setup_logging`` signal runs
  ``configure_logging``, so worker records use the same one-line format as the API;
- ``QUEUE_ERRORS`` lists the exception types a publish raises when the broker is down, so
  callers catch one tuple instead of knowing kombu and redis;
- the app holds a ``WorkerDatabase`` that builds nothing until a task first calls
  ``worker_session(self.app)``, and the ``worker_process_shutdown`` and ``worker_shutdown``
  signals release it, so the API and the scheduler, which only build the app, never connect.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import redis.exceptions
from celery import Celery, signals
from kombu import Queue
from kombu.exceptions import OperationalError
from sqlalchemy.orm import Session

from app.core.config import WorkerSettings
from app.core.log_config import configure_logging
from app.core.worker_db import WorkerDatabase

__all__ = [
    "QUEUE_DEFAULT",
    "QUEUE_ERRORS",
    "QUEUE_SCORING",
    "LabelSuiteCelery",
    "create_celery_app",
    "database_of",
    "settings_of",
    "worker_session",
]

QUEUE_DEFAULT = "default"
"""The queue for chores (mail and other short background work); the default queue."""

QUEUE_SCORING = "scoring"
"""The queue for scoring work (architecture.mdx §非同步任務)."""

QUEUE_ERRORS = (OperationalError, redis.exceptions.RedisError, OSError)
"""The exception types that mean the broker is unreachable when a message is published."""

_APP_NAME = "label_suite"
_RESULT_EXPIRES_SECONDS = 86400
_SOCKET_TIMEOUT_SECONDS = 2
_LOGGING_RECEIVER_ID = "label-suite-configure-logging"
_DATABASE_DISPOSAL_RECEIVER_ID = "label-suite-dispose-worker-database"
_BEAT_MAX_LOOP_SECONDS = 60


class LabelSuiteCelery(Celery):
    """A ``Celery`` app that keeps the settings it was built from and its process's database.

    A task reads its process's settings through ``settings_of(self.app)`` and opens a
    database session through ``worker_session(self.app)``, so the API (eager or not) and the
    worker each decide with the settings they loaded.

    Args:
        settings: The settings the app was built from. ``worker_database`` only records them;
            no engine is built and no connection is opened here.
    """

    def __init__(self, settings: WorkerSettings) -> None:
        super().__init__(_APP_NAME, set_as_current=False)
        self.worker_settings = settings
        self.worker_database = WorkerDatabase(settings)


def settings_of(app: Celery) -> WorkerSettings | None:
    """Return the settings ``app`` was built from, or ``None`` for any other Celery app."""
    return app.worker_settings if isinstance(app, LabelSuiteCelery) else None


def database_of(app: Celery) -> WorkerDatabase | None:
    """Return the worker database ``app`` holds, or ``None`` for any other Celery app."""
    return app.worker_database if isinstance(app, LabelSuiteCelery) else None


@contextmanager
def worker_session(app: Celery) -> Iterator[Session]:
    """Yield a sync ``Session`` for a task running on ``app``.

    A bound task writes ``with worker_session(self.app) as db:``. The session comes from
    ``WorkerDatabase.session()``: it never commits (the task, or the service it hands the
    session to, commits as often as it needs), it is rolled back and the exception re-raised
    unchanged on an error, and it is closed either way, returning the connection to the pool.
    The first call in a process builds that process's engine.

    Args:
        app: The task's own app (``self.app`` in a bound task).

    Raises:
        RuntimeError: ``app`` was not built by ``create_celery_app``; this is an assembly
            error, and no connection is opened.
    """
    database = database_of(app)
    if database is None:
        raise RuntimeError("worker_session needs a Celery app built by create_celery_app")
    with database.session() as session:
        yield session


def create_celery_app(settings: WorkerSettings) -> LabelSuiteCelery:
    """Build the Celery app for ``settings``.

    Args:
        settings: Supplies the broker and result backend (``REDIS_URL`` with
            databases 0 and 1), the eager switch and ``LOG_LEVEL``.

    Returns:
        A configured app with no task module included, holding ``settings``;
        building it opens no connection and does not make it the current app.

    Side effects:
        Connects one receiver to Celery's process-wide ``setup_logging`` signal that
        calls ``configure_logging(settings)``, and one to each of ``worker_process_shutdown``
        and ``worker_shutdown`` that disposes of this app's ``worker_database``. A later call
        replaces those receivers, so the signals always act on the most recent app.
    """
    app = LabelSuiteCelery(settings)
    app.conf.update(
        broker_url=settings.broker_url(),
        result_backend=settings.result_backend_url(),
        task_queues=(Queue(QUEUE_DEFAULT), Queue(QUEUE_SCORING)),
        task_default_queue=QUEUE_DEFAULT,
        task_serializer="json",
        result_serializer="json",
        accept_content=["json"],
        result_accept_content=["json"],
        result_expires=_RESULT_EXPIRES_SECONDS,
        broker_transport_options={
            "socket_connect_timeout": _SOCKET_TIMEOUT_SECONDS,
            "socket_timeout": _SOCKET_TIMEOUT_SECONDS,
        },
        task_publish_retry_policy={
            "max_retries": 2,
            "interval_start": 0,
            "interval_step": 0.5,
            "interval_max": 1,
        },
        task_always_eager=settings.celery_task_always_eager,
        task_eager_propagates=False,
        worker_hijack_root_logger=False,
        timezone="UTC",
        enable_utc=True,
        beat_max_loop_interval=_BEAT_MAX_LOOP_SECONDS,
    )
    _connect_logging(settings)
    _connect_database_disposal(app)
    return app


def _connect_logging(settings: WorkerSettings) -> None:
    """Make Celery's ``setup_logging`` signal run ``configure_logging(settings)``."""

    def configure(**_: Any) -> None:
        configure_logging(settings)

    signals.setup_logging.disconnect(dispatch_uid=_LOGGING_RECEIVER_ID)
    signals.setup_logging.connect(configure, weak=False, dispatch_uid=_LOGGING_RECEIVER_ID)


def _connect_database_disposal(app: LabelSuiteCelery) -> None:
    """Make the worker's shutdown signals release ``app``'s database connections."""

    def dispose(**_: Any) -> None:
        app.worker_database.dispose()

    for signal in (signals.worker_process_shutdown, signals.worker_shutdown):
        signal.disconnect(dispatch_uid=_DATABASE_DISPOSAL_RECEIVER_ID)
        signal.connect(dispose, weak=False, dispatch_uid=_DATABASE_DISPOSAL_RECEIVER_ID)
