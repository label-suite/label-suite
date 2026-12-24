"""The worker with a stopwatch, for scripts/measure-dataset-import.mjs only.

Mounted into the measured container and never part of an image, like ``timed_app.py``. It runs the
real worker and only notes how long ``DatasetRemovalService.remove`` took and the longest time of it
that others who write had to wait: from the first write of a transaction to its end. One JSON line
per deletion goes to ``RESULTS``, never content; ``steps`` names the statements by their first word
and table, with the seconds of each kind.
"""

import functools
import json
import time
import uuid
from typing import Any

from sqlalchemy import Engine, event
from sqlalchemy.orm import Session

from app.modules.task.service import DatasetRemovalService
from app.worker import celery_app as celery

__all__ = ["celery"]

RESULTS = "/tmp/measure-dataset-removal.jsonl"  # noqa: S108 - a throwaway container


class _Stopwatch:
    """Listens to the statements and transactions of one session."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._begun = 0.0
        self._wrote: float | None = None
        self.steps: dict[str, float] = {}
        self.holds: list[float] = []
        self._listeners = (
            (Engine, "before_cursor_execute", self._begins),
            (Engine, "after_cursor_execute", self._ends),
            (Session, "after_commit", self._over),
            (Session, "after_rollback", self._over),
        )

    def __enter__(self) -> "_Stopwatch":
        for listener in self._listeners:
            event.listen(*listener)
        return self

    def __exit__(self, *_: object) -> None:
        for listener in self._listeners:
            event.remove(*listener)

    def _begins(self, _conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        self._begun = time.perf_counter()
        if self._wrote is None and statement.lstrip().startswith("DELETE"):
            self._wrote = self._begun

    def _ends(self, _conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        now, words = time.perf_counter(), statement.split()
        table = next((each for each in words if each.startswith(("dataset", "task_"))), "")
        step = f"{words[0]} {table}"
        self.steps[step] = self.steps.get(step, 0) + now - self._begun
        if self._wrote is None and words[0] == "UPDATE":
            # It does nothing but take the lock, so the wait for it is not counted.
            self._wrote = now

    def _over(self, session: Session) -> None:
        if session is self._session and self._wrote is not None:
            self.holds.append(time.perf_counter() - self._wrote)
            self._wrote = None


def _install() -> None:
    service: Any = DatasetRemovalService
    remove = service.remove

    @functools.wraps(remove)
    def timed(self: Any, version_id: uuid.UUID) -> Any:
        started, result = time.perf_counter(), "failed"
        watch = _Stopwatch(self._db)
        try:
            with watch:
                outcome = remove(self, version_id)
            result = outcome.result.value
            return outcome
        finally:
            line = {
                "version": str(version_id),
                "result": result,
                "total": time.perf_counter() - started,
                "hold": max(watch.holds, default=None),
                "steps": list(watch.steps.items()),
            }
            with open(RESULTS, "a", encoding="utf-8") as results:
                results.write(json.dumps(line) + "\n")

    service.remove = timed


_install()
