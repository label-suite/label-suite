"""Stopping a sync job at one of its statements, while the test goes on (export-files 7.1).

The worker's sessions block their thread, so a job runs in a thread of its own and is held there.
"""

import asyncio
import threading
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager
from dataclasses import dataclass
from typing import Any

from sqlalchemy import Engine, event

__all__ = ["Hold", "held_at", "meeting_at"]

WAIT_SECONDS = 30.0


@dataclass(frozen=True)
class Hold:
    """A thread held at a statement: ``reached`` once it is, ``go_on`` to release it."""

    reached: asyncio.Event
    go_on: threading.Event


@asynccontextmanager
async def held_at(text: str, *, after: bool = False) -> AsyncIterator[Hold]:
    """Hold the first thread that sends a statement starting with ``text``.

    Let it go on, and wait for every thread, before the block ends: a listener must not be taken
    away while a statement goes through it.

    Args:
        text: How the statement starts, its white space made one.
        after: Hold it once the statement was executed, so its locks are taken.

    Yields:
        What tells that a thread is held, and lets it go on.
    """
    loop = asyncio.get_running_loop()
    held, first = Hold(asyncio.Event(), threading.Event()), threading.Lock()

    def hold(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if " ".join(statement.split()).startswith(text) and first.acquire(blocking=False):
            loop.call_soon_threadsafe(held.reached.set)
            assert held.go_on.wait(WAIT_SECONDS), "nobody let the job go on"

    name = "after_cursor_execute" if after else "before_cursor_execute"
    event.listen(Engine, name, hold)
    try:
        yield held
    finally:
        held.go_on.set()
        event.remove(Engine, name, hold)


@contextmanager
def meeting_at(text: str, parties: int = 2) -> Iterator[None]:
    """Let nobody send a statement starting with ``text`` before ``parties`` threads want to."""
    barrier = threading.Barrier(parties, timeout=WAIT_SECONDS)

    def meet(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if " ".join(statement.split()).startswith(text):
            barrier.wait()

    event.listen(Engine, "before_cursor_execute", meet)
    try:
        yield
    finally:
        event.remove(Engine, "before_cursor_execute", meet)
