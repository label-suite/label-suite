"""The worker's sync database, held per process (worker-db-session design D4, D5).

``WorkerDatabase`` gives a Celery worker process its sync SQLAlchemy sessions. Building it
only records the settings: the engine is created by the first ``session()`` call, so the
API process and the scheduler, which build the same Celery app but never run a database
task, never connect. The engine belongs to the process that built it; a forked child that
finds a different process id drops the inherited pool without closing the parent's
connections and builds its own.

Core's contract is that a worker session is exactly ``Session``, never a subclass, and
``app.core.db.is_core_session(session, "worker")`` is where that is decided. So each session
is built as ``Session(engine, expire_on_commit=False)`` itself, not through a
``sessionmaker``, which would build a generated subclass.

Tasks reach it through ``app.core.celery_app.worker_session(self.app)``. This module does not
import Celery.
"""

import os
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager

from sqlalchemy import Engine
from sqlalchemy.orm import Session

from app.core.config import DatabaseSettings
from app.core.db import SQLITE_BUSY_TIMEOUT_SECONDS, create_sync_engine

__all__ = ["WorkerDatabase"]


class WorkerDatabase:
    """One worker process's sync engine, built on first use and released by ``dispose()``.

    Args:
        settings: The database settings the engine is built from.
        pid: Returns the current process id; replaced in tests to simulate a fork.
        busy_timeout_seconds: Lite tier only: how long a connection waits for a writer's
            lock; the API's own ``SQLITE_BUSY_TIMEOUT_SECONDS`` unless a test bounds it.
    """

    def __init__(
        self,
        settings: DatabaseSettings,
        *,
        pid: Callable[[], int] = os.getpid,
        busy_timeout_seconds: float = SQLITE_BUSY_TIMEOUT_SECONDS,
    ) -> None:
        self._settings = settings
        self._busy_timeout_seconds = busy_timeout_seconds
        self._pid = pid
        self._lock = threading.Lock()
        self._engine: Engine | None = None
        self._owner_pid: int | None = None

    @property
    def engine(self) -> Engine | None:
        """The engine this process built, or ``None`` before the first session and after dispose."""
        return self._engine

    @contextmanager
    def session(self) -> Iterator[Session]:
        """Yield one sync ``Session``; the caller commits, as often as it needs to.

        The session never commits by itself, and ``expire_on_commit`` is off, so objects stay
        readable after each commit. On an ``Exception`` the session is rolled back and the
        exception re-raised unchanged, with no log; either way the session is closed, which
        discards anything uncommitted and returns the connection to the pool.

        Side effects:
            The first call in a process builds the engine (on the Lite tier this also creates
            the directory of ``SQLITE_PATH``).

        Yields:
            The session.
        """
        session = Session(self._engine_for_this_process(), expire_on_commit=False)
        try:
            yield session
        except Exception:
            session.rollback()
            raise
        finally:
            session.close()

    def dispose(self) -> None:
        """Release this process's engine and return to the not-built state.

        Closes every pooled connection the engine opened in this process. An engine inherited
        from another process is dropped without closing its connections, which still belong to
        that process. Safe to call when nothing was built and to call repeatedly.
        """
        with self._lock:
            engine, owner_pid = self._engine, self._owner_pid
            self._engine = None
            self._owner_pid = None
        if engine is not None:
            engine.dispose(close=owner_pid == self._pid())

    def _engine_for_this_process(self) -> Engine:
        """Return this process's engine, building it first when needed."""
        with self._lock:
            current_pid = self._pid()
            if self._engine is not None and self._owner_pid != current_pid:
                self._engine.dispose(close=False)
                self._engine = None
            if self._engine is None:
                self._engine = create_sync_engine(
                    self._settings, busy_timeout_seconds=self._busy_timeout_seconds
                )
                self._owner_pid = current_pid
            return self._engine
