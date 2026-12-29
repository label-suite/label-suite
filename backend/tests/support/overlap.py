"""Two actions at the same time, in a given order (annotation-submission 5.1).

``in_order`` stops the first action inside its transaction, lets the second one come as far as it
gets, and only then lets the first go on. Nothing sleeps, and whatever takes longer than
``WAIT_SECONDS`` counts as a deadlock. SQLite has one writer at a time, so there the two run one
after the other, with the same outcome.

``overlapping`` is for two that must really meet on both databases: on SQLite, too, the second one
has sent its first statement and has not ended while the first one holds the write lock.
"""

import asyncio
from collections.abc import Coroutine
from typing import Any

from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.support.pause import Pause
from tests.support.task_lock import WAIT_SECONDS, until_one_waits

__all__ = ["Arrival", "in_order", "overlapping"]


async def in_order[A, B](
    engine: AsyncEngine,
    first: Coroutine[Any, Any, A],
    second: Coroutine[Any, Any, B],
    *,
    stop_before: str,
    waits: bool = True,
) -> tuple[A, B]:
    """Let ``first`` get ahead of ``second`` and return what both answered.

    Args:
        engine: The engine ``first`` uses.
        first: The action that gets ahead; not started.
        second: The one that overlaps with it; not started.
        stop_before: What only the statement holds that ``first`` stops before, its locks
            taken by then.
        waits: Whether ``second`` has to wait for ``first``; else it has to end while ``first``
            still holds its locks.

    Raises:
        TimeoutError: One of the two never came to its end.
    """
    if engine.dialect.name == "sqlite":
        return await first, await second
    async with asyncio.timeout(3 * WAIT_SECONDS):
        with Pause(engine.sync_engine, stop_before) as pause:
            leading = asyncio.create_task(first)
            stopped = asyncio.create_task(pause.reached.wait())
            await asyncio.wait({leading, stopped}, return_when=asyncio.FIRST_COMPLETED)
            assert pause.reached.is_set(), "the first action ended before it was to stop"
            following = asyncio.create_task(second)
            try:
                if waits:
                    await until_one_waits(engine)
                    assert not following.done()
                else:
                    await asyncio.wait_for(asyncio.shield(following), WAIT_SECONDS)
            finally:
                pause.go_on.set()
            return await leading, await following


class Arrival:
    """Tells when a statement is sent, once it is ``armed``.

    It listens from before anybody is stopped until everybody has ended: a listener must not be
    added or taken away while a statement stands in the middle of them.
    """

    def __init__(self, engine: Engine, statement: str, *, armed: bool) -> None:
        self.came, self.armed = asyncio.Event(), armed
        self._engine, self._statement = engine, statement
        self._loop = asyncio.get_running_loop()

    def _watch(self, _conn: Any, _cursor: Any, sent: str, *_: Any) -> None:
        if self.armed and " ".join(sent.split()).startswith(self._statement):
            self._loop.call_soon_threadsafe(self.came.set)

    def __enter__(self) -> "Arrival":
        event.listen(self._engine, "before_cursor_execute", self._watch)
        return self

    def __exit__(self, *_: object) -> None:
        event.remove(self._engine, "before_cursor_execute", self._watch)


async def overlapping[A, B](
    engine: AsyncEngine,
    first: Coroutine[Any, Any, A],
    second: Coroutine[Any, Any, B],
    *,
    stop_before: str,
    then_at: str,
) -> tuple[A, B]:
    """Stop ``first`` with its locks taken until ``second`` waits for them; return both answers.

    Args:
        engine: The engine of the app.
        first: What gets the unit; not started.
        second: What has to wait for it; not started.
        stop_before: What ``first`` stops before.
        then_at: The statement ``second`` waits with. SQLite does not say who waits, so there it
            counts that the statement was sent.
    """
    async with asyncio.timeout(3 * WAIT_SECONDS):
        arrival = Arrival(engine.sync_engine, then_at, armed=False)
        with arrival, Pause(engine.sync_engine, stop_before) as pause:
            leading = asyncio.create_task(first)
            await pause.reached.wait()
            arrival.armed = True
            following = asyncio.create_task(second)
            try:
                await arrival.came.wait()
                if engine.dialect.name != "sqlite":
                    await until_one_waits(engine)
                assert not following.done()
            finally:
                pause.go_on.set()
            return await leading, await following
