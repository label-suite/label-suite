"""Overlap a request with another transaction that holds a task's lock.

``held_task`` keeps a transaction open that locked the task's row the way every member change
does. ``start_waiting`` starts a request and returns once it stands at that lock: it watches
the statements the app sends and requires the request's first write to a task table to be the
lock, ``UPDATE task``. A request that ends, writes something else first or never gets there
fails the test with what happened, so a release never comes before the request asked. On
PostgreSQL the wait itself is then read from ``pg_stat_activity``; SQLite has one write lock
for the whole file and no view of who waits, so there the attempt is what can be seen.
"""

import asyncio
import re
import uuid
from collections.abc import AsyncIterator, Coroutine, Iterator
from contextlib import asynccontextmanager, contextmanager
from typing import Any

import pytest
from sqlalchemy import Engine, Update, event, text, update
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.clock import utc_now
from app.core.db import Base
from app.modules.task.models import Task

__all__ = ["WAIT_SECONDS", "held_task", "start_waiting", "touch", "until_one_waits"]

WAIT_SECONDS = 10.0
"""How long a request may take to start waiting for the lock."""

_WAITING = text(
    "SELECT count(*) FROM pg_stat_activity"
    " WHERE wait_event_type = 'Lock' AND datname = current_database()"
)
_WRITE = re.compile(r"\s*(INSERT INTO|UPDATE|DELETE FROM)\s+\"?(\w+)", re.IGNORECASE)
_LOCK = "UPDATE task"


def _task_tables() -> frozenset[str]:
    """Return the tables the task module's models map, and the audit log it writes to."""
    mapped = {
        mapper.local_table.name  # type: ignore[attr-defined]
        for mapper in Base.registry.mappers
        if mapper.class_.__module__.startswith("app.modules.task.models")
    }
    return frozenset(mapped | {"audit_events"})


@contextmanager
def _first_task_write() -> Iterator[asyncio.Future[str]]:
    """Yield a future of the first write to a task table, as ``UPDATE task``."""
    tables = _task_tables()
    loop = asyncio.get_running_loop()
    found: asyncio.Future[str] = loop.create_future()

    def settle(write: str) -> None:
        if not found.done():
            found.set_result(write)

    def watch(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        write = _WRITE.match(statement)
        if write is not None and write.group(2) in tables:
            loop.call_soon_threadsafe(settle, f"{write.group(1).upper()} {write.group(2)}")

    event.listen(Engine, "before_cursor_execute", watch)
    try:
        yield found
    finally:
        event.remove(Engine, "before_cursor_execute", watch)


async def start_waiting[T](
    engine: AsyncEngine, request: Coroutine[Any, Any, T], *, patience: float = WAIT_SECONDS
) -> asyncio.Task[T]:
    """Start ``request`` and return it once it waits for a task's lock.

    Another transaction must already hold the lock and send nothing until this returns.

    Args:
        engine: An engine on the test database, to look at who waits on PostgreSQL.
        request: The request to hold back.
        patience: How long it may take to get to the lock.

    Returns:
        The running request, not done; the caller releases the lock and awaits it.
    """
    with _first_task_write() as first_write:
        running = asyncio.create_task(request)
        either: set[asyncio.Future[Any]] = {running, first_write}
        try:
            await asyncio.wait(either, timeout=patience, return_when=asyncio.FIRST_COMPLETED)
            if not first_write.done():
                pytest.fail(
                    "the request ended without asking for the task's lock"
                    if running.done()
                    else f"the request did not ask for the task's lock within {patience} seconds"
                )
            if first_write.result() != _LOCK:
                pytest.fail(
                    f"the request's first write was {first_write.result()}, not the task's lock"
                )
            if engine.dialect.name != "sqlite":
                await until_one_waits(engine, patience)
            if running.done():
                pytest.fail("the request went on although the task's lock was held")
        except BaseException:
            running.cancel()
            await asyncio.gather(running, return_exceptions=True)
            raise
    return running


async def until_one_waits(engine: AsyncEngine, patience: float = WAIT_SECONDS) -> None:
    """Return once PostgreSQL shows a request waiting for a lock; fail when none ever does."""
    deadline = asyncio.get_running_loop().time() + patience
    async with engine.connect() as probe:
        while not await probe.scalar(_WAITING):
            await probe.rollback()
            if asyncio.get_running_loop().time() > deadline:
                pytest.fail("no request ever waited for the task's lock")
            await asyncio.sleep(0.02)


@asynccontextmanager
async def held_task(engine: AsyncEngine, *changes: Update) -> AsyncIterator[None]:
    """Hold another transaction that locked the task and made ``changes``; commit at the end."""
    async with engine.connect() as conn:
        for change in changes:
            await conn.execute(change)
        yield
        await conn.commit()


def touch(task_id: uuid.UUID, **values: Any) -> Update:
    """Return the ``UPDATE`` that locks the task, with ``values`` on top."""
    return update(Task).where(Task.id == task_id).values(updated_at=utc_now(), **values)
