"""The backend with a stopwatch, for scripts/measure-dataset-import.mjs only.

Mounted into the measured container and never part of an image. It serves the real
application and changes nothing it does: it only notes when the steps of ``createTask`` and
``updateTaskDataset`` start and end, because the import logs nothing by design (Hard Rule 6).
One JSON line per request goes to ``RESULTS``; it holds the request's ``Idempotency-Key`` or
``X-Measure-Key``, the status and seconds, never content.
"""

import functools
import json
import time
from collections.abc import Awaitable, Callable
from contextvars import ContextVar
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.main import create_app as create_real_app
from app.modules.dataset.service import DatasetReplacementService, importing
from app.modules.task.repository import TaskCreationRepository, TaskSettingsRepository

RESULTS = "/tmp/measure-dataset-import.jsonl"  # noqa: S108 - a throwaway container

_marks: ContextVar[dict[str, Any] | None] = ContextVar("marks", default=None)


def _mark(name: str) -> None:
    marks = _marks.get()
    if marks is not None:
        marks[name] = time.perf_counter()


def _timed_async(name: str, call: Callable[..., Awaitable[Any]]) -> Callable[..., Awaitable[Any]]:
    @functools.wraps(call)
    async def timed(*args: Any, **kwargs: Any) -> Any:
        _mark(f"{name}_start")
        try:
            return await call(*args, **kwargs)
        finally:
            _mark(f"{name}_end")

    return timed


def _install() -> None:
    read = importing.prepare_import

    def timed_read(*args: Any, **kwargs: Any) -> Any:
        # Runs in the reader's thread, so the time in the queue before it is not counted.
        _mark("read_start")
        try:
            return read(*args, **kwargs)
        finally:
            _mark("read_end")

    importing.prepare_import = timed_read
    service: Any = importing.DatasetImportService
    service.store = _timed_async("store", service.store)
    service.write = _timed_async("write", service.write)
    # The task's rows are the first ones written: once they are in, SQLite's write lock is
    # held until the commit. The wait for the lock comes before and is not counted.
    repository: Any = TaskCreationRepository
    repository.add_task = _timed_async("first_write", repository.add_task)
    # A change of the files starts with the write of the task instead.
    settings: Any = TaskSettingsRepository
    settings.update_current = _timed_async("first_write", settings.update_current)
    replacements: Any = DatasetReplacementService
    replacements.replace_files = _timed_async("write", replacements.replace_files)
    session: Any = AsyncSession
    session.commit = _timed_async("commit", session.commit)


def _line(key: str, marks: dict[str, Any]) -> str:
    def between(start: str, end: str) -> float | None:
        return marks[end] - marks[start] if start in marks and end in marks else None

    wrote = "write_start" in marks
    return json.dumps(
        {
            "key": key,
            "status": marks.get("status"),
            "read": between("read_start", "read_end"),
            "readSpan": [marks.get("read_start"), marks.get("read_end")],
            "store": between("store_start", "store_end"),
            "write": between("write_start", "write_end"),
            "hold": between("first_write_end", "commit_end") if wrote else None,
            "backend": between("received", "responded"),
            "backendSpan": [marks.get("received"), marks.get("responded")],
        }
    )


def _is_timed(method: str | None, path: str) -> bool:
    if method == "PUT":
        return path.startswith("/api/v1/tasks/") and path.endswith("/task-dataset")
    return method == "POST" and path == "/api/v1/tasks"


def create_app() -> Callable[..., Awaitable[None]]:
    """Return the real application behind the stopwatch (uvicorn ``--factory``)."""
    _install()
    app = create_real_app()

    async def timed(scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] != "http" or not _is_timed(scope.get("method"), scope["path"]):
            await app(scope, receive, send)
            return
        marks: dict[str, Any] = {}
        _marks.set(marks)

        async def noting_receive() -> Any:
            message = await receive()
            if message["type"] == "http.request" and "received" not in marks:
                _mark("received")
            return message

        async def noting_send(message: Any) -> None:
            if message["type"] == "http.response.start":
                _mark("responded")
                marks["status"] = message["status"]
            await send(message)

        try:
            await app(scope, noting_receive, noting_send)
        finally:
            headers = dict(scope["headers"])
            sent = headers.get(b"idempotency-key") or headers.get(b"x-measure-key", b"")
            key = sent.decode("ascii", "replace")
            with open(RESULTS, "a", encoding="utf-8") as results:  # noqa: ASYNC230
                results.write(_line(key, marks) + "\n")

    return timed
