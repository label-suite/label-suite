"""Stopping a request between two of its statements, to change the data meanwhile.

``Pause`` waits inside the driver's own await, so the event loop and every other connection go
on. ``read_during`` sends a request, does a change once the request has stopped, and lets it go
on.
"""

import asyncio
from collections.abc import Awaitable, Callable, Coroutine
from typing import Any

from sqlalchemy import Engine, event
from sqlalchemy.util import await_only

__all__ = ["Pause", "read_during"]

WAIT_SECONDS = 30.0


class Pause:
    """Stops the first statement that holds ``text``, before the driver gets it.

    The statement event runs where the driver's own calls are awaited, so it can wait
    without stopping the event loop: everything else goes on, on other connections.
    """

    def __init__(self, engine: Engine, text: str) -> None:
        """Wait for a statement of ``engine`` that holds ``text``, its white space made one."""
        self.reached, self.go_on = asyncio.Event(), asyncio.Event()
        self._engine, self._text = engine, text

    def _before(self, _conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if self._text in " ".join(statement.split()) and not self.reached.is_set():
            self.reached.set()
            await_only(self.go_on.wait())

    def __enter__(self) -> "Pause":
        """Start watching."""
        event.listen(self._engine, "before_cursor_execute", self._before)
        return self

    def __exit__(self, *_: object) -> None:
        """Stop watching."""
        event.remove(self._engine, "before_cursor_execute", self._before)


async def read_during[T](
    engine: Engine,
    before: str,
    reading: Coroutine[Any, Any, T],
    change: Callable[[], Awaitable[object]],
) -> T:
    """Run ``reading`` with ``change`` committed before its first statement that holds ``before``.

    Args:
        engine: The engine the reading uses; ``change`` may use it on another connection.
        before: What only that statement holds.
        reading: The request, not started.
        change: The change; it commits.
    """
    with Pause(engine, before) as pause:
        running = asyncio.create_task(reading)
        async with asyncio.timeout(WAIT_SECONDS):
            await pause.reached.wait()
        try:
            await change()
        finally:
            pause.go_on.set()
        return await running
