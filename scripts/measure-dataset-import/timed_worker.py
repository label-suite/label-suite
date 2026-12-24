"""The worker with a stopwatch, for scripts/measure-dataset-import.mjs only.

Mounted into the measured container and never part of an image, like ``timed_app.py``. It runs the
real worker and only notes how long ``DatasetRemovalService.remove`` took and how long of that it
held the lock others wait for: from the end of its first write, once the wait for the lock is over,
to the end of the transaction. One JSON line per deletion goes to ``RESULTS``, never content;
``steps`` names the statements by their first word and table, with the seconds of each.
"""

import functools
import json
import time
import uuid
from typing import Any

from sqlalchemy import Engine, event

from app.modules.task.service import DatasetRemovalService
from app.worker import celery_app as celery

__all__ = ["celery"]

RESULTS = "/tmp/measure-dataset-removal.jsonl"  # noqa: S108 - a throwaway container


def _install() -> None:
    service: Any = DatasetRemovalService
    remove = service.remove

    @functools.wraps(remove)
    def timed(self: Any, version_id: uuid.UUID) -> Any:
        marks: dict[str, float] = {}
        steps: list[tuple[str, float]] = []

        def begins(*_: Any) -> None:
            marks["begun"] = time.perf_counter()

        def wrote(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
            now, words = time.perf_counter(), statement.split()
            table = next((each for each in words if each.startswith("dataset")), "")
            steps.append((f"{words[0]} {table}", now - marks["begun"]))
            if words[0] == "UPDATE":
                marks.setdefault("wrote", now)

        event.listen(Engine, "before_cursor_execute", begins)
        event.listen(Engine, "after_cursor_execute", wrote)
        started = time.perf_counter()
        result = "failed"
        try:
            outcome = remove(self, version_id)
            result = outcome.result.value
            return outcome
        finally:
            ended = time.perf_counter()
            event.remove(Engine, "before_cursor_execute", begins)
            event.remove(Engine, "after_cursor_execute", wrote)
            line = {
                "version": str(version_id),
                "result": result,
                "total": ended - started,
                "hold": ended - marks["wrote"] if "wrote" in marks else None,
                "steps": steps,
            }
            with open(RESULTS, "a", encoding="utf-8") as results:
                results.write(json.dumps(line) + "\n")

    service.remove = timed


_install()
