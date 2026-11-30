"""``LabelSuiteScheduler``: the Celery beat scheduler of the ``scheduler`` container (D2, D8).

It is ``PersistentScheduler`` with two additions. ``setup_schedule`` writes one ``INFO``
line naming the trigger time and the registered jobs (not ``__init__``: Celery builds
schedulers lazily for introspection, and those must stay silent). Every ``tick`` touches
a liveness file, which the container health check reads; beat wakes at least once a
minute (``beat_max_loop_interval``), so a file older than a few minutes means beat is
stuck or gone. The file says nothing about whether a daily job succeeded.

Catching up after downtime comes from ``PersistentScheduler`` itself: each entry's
``last_run_at`` is kept in the shelve state file, and with ``beat_cron_starting_deadline``
left at ``None`` a ``crontab`` that missed one or more trigger times is due exactly once.
A missing or unreadable state file counts as a first start, which publishes nothing
until the next trigger time.
"""

import logging
from pathlib import Path
from typing import Any

from celery import Celery
from celery.beat import PersistentScheduler

from app.core.celery_app import settings_of
from app.scheduler.observability import LOGGER_NAME

__all__ = ["HEARTBEAT_PATH", "LabelSuiteScheduler"]

HEARTBEAT_PATH = Path("/tmp/label-suite-beat.alive")  # noqa: S108 - per-container liveness file
"""The liveness file every ``tick`` touches; the ``scheduler`` health check reads its mtime."""

_log = logging.getLogger(LOGGER_NAME)


class LabelSuiteScheduler(PersistentScheduler):
    """The beat scheduler that announces itself and keeps a liveness file fresh.

    Args:
        app: The Celery app built by ``create_celery_app``; its settings supply the
            trigger time shown in the start-up line and its ``beat_schedule`` the jobs.
        *args: Passed on to ``PersistentScheduler``.
        heartbeat_path: The liveness file; ``HEARTBEAT_PATH`` by default. Tests pass a
            path under ``tmp_path``.
        **kwargs: Passed on to ``PersistentScheduler`` (``schedule_filename``,
            ``max_interval``, ``lazy``).
    """

    def __init__(
        self, app: Celery, *args: Any, heartbeat_path: Path | None = None, **kwargs: Any
    ) -> None:
        # Set before super().__init__, which runs setup_schedule unless lazy.
        self.heartbeat_path = heartbeat_path if heartbeat_path is not None else HEARTBEAT_PATH
        super().__init__(app, *args, **kwargs)

    def setup_schedule(self) -> None:
        """Open the state file and merge the schedule, then write the start-up line.

        Side effects:
            Opens or creates the shelve state file (``PersistentScheduler``) and writes
            one ``INFO`` line ``scheduler=enabled at=<HH:MM>Z jobs=<names>``, the names
            comma-separated in registration order.
        """
        super().setup_schedule()
        settings = settings_of(self.app)
        trigger = settings.daily_jobs_utc_time if settings is not None else None
        shown = f"{trigger:%H:%M}Z" if trigger is not None else "-"
        names = ",".join(self.app.conf.beat_schedule or {}) or "-"
        _log.info("scheduler=enabled at=%s jobs=%s", shown, names)

    def tick(self, *args: Any, **kwargs: Any) -> float:
        """Touch the liveness file, then run one beat iteration.

        Returns:
            Seconds until beat should tick again, as ``PersistentScheduler.tick``.

        Side effects:
            Creates or updates ``heartbeat_path``; publishes at most one due job.
        """
        self.heartbeat_path.touch()
        interval: float = super().tick(*args, **kwargs)
        return interval
