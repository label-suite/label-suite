"""Helpers of the dataset tests: watch the statements, and make two transactions meet.

``statements`` records the SQL an engine sends. ``overlapped`` runs one change, holds its
transaction open while a second one starts, and commits it once the second one waits, so the
two really overlap on PostgreSQL. SQLite has one writer for the whole file, so there the
second one simply runs after the first.
"""

import asyncio
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from typing import Any

from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from tests.support.task_lock import until_one_waits

__all__ = ["Change", "overlapped", "statements"]

type Change = Callable[[AsyncSession], Awaitable[object]]
"""One change of a dataset; it does not commit."""


@contextmanager
def statements(engine: AsyncEngine) -> Iterator[list[str]]:
    """Collect the text of every statement the engine sends inside the block."""
    seen: list[str] = []

    def record(*args: Any) -> None:
        seen.append(str(args[2]))

    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)


async def _outcome(engine: AsyncEngine, change: Change) -> object:
    """Run a change in its own transaction; return its result or the exception it raised."""
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        try:
            result = await change(db)
            await db.commit()
        except Exception as error:
            await db.rollback()
            return error
        return result


async def overlapped(engine: AsyncEngine, first: Change, second: Change) -> tuple[object, object]:
    """Make ``second`` meet ``first`` before it commits; return both results or exceptions."""
    if engine.dialect.name == "sqlite":
        return await _outcome(engine, first), await _outcome(engine, second)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        result = await first(db)
        waiting = asyncio.create_task(_outcome(engine, second))
        await until_one_waits(engine)
        await db.commit()
    return result, await waiting
