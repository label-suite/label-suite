"""Two actions at the same time, in a given order (annotation-submission 5.1).

``in_order`` stops the first action inside its transaction, lets the second one come as far as it
gets, and only then lets the first go on. Nothing sleeps, and whatever takes longer than
``WAIT_SECONDS`` counts as a deadlock. SQLite has one writer at a time, so there the two run one
after the other, with the same outcome.
"""

import asyncio
from collections.abc import Coroutine
from typing import Any

from sqlalchemy.ext.asyncio import AsyncEngine

from tests.support.pause import Pause
from tests.support.task_lock import WAIT_SECONDS, until_one_waits

__all__ = ["in_order"]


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
