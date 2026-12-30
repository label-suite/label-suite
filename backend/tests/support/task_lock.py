"""Overlap a request with another transaction that holds a task's lock.

``held_task`` keeps a transaction open that locked the task's row the way every member change
does. ``start_waiting`` starts a request and returns once it stands at that lock: it watches
the statements the app sends and requires the request's first write to a task table to be the
lock, ``UPDATE task``. A request that ends, writes something else first or never gets there
fails the test with what happened, so a release never comes before the request asked. On
PostgreSQL the wait itself is then read from ``pg_stat_activity``; SQLite has one write lock
for the whole file and no view of who waits, so there the attempt is what can be seen.

Of two requests that wait, nobody knows which one gets the lock: PostgreSQL wakes the first one,
but when the other transaction has changed the row, both have to lock its new version, and the
second one is there first now and then. A test that needs a known order uses ``in_turn``.
"""

import asyncio
import re
import uuid
from collections.abc import AsyncIterator, Coroutine, Iterator
from contextlib import asynccontextmanager, contextmanager
from contextvars import ContextVar, copy_context
from typing import Any

import pytest
from sqlalchemy import Engine, Update, event, select, text, update
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine
from sqlalchemy.util import await_only

from app.core.clock import utc_now
from app.core.db import Base
from app.modules.task.models import (
    AnnotationReviewUnit,
    Task,
    TaskAnnotationAssignment,
    TaskMembership,
)

__all__ = [
    "WAIT_SECONDS",
    "held_task",
    "held_unit",
    "in_turn",
    "start_waiting",
    "touch",
    "until_one_waits",
    "waiting_requests",
]

WAIT_SECONDS = 10.0
"""How long a request may take to start waiting for the lock."""

_WAITING = text(
    "SELECT count(*) FROM pg_stat_activity"
    " WHERE wait_event_type = 'Lock' AND datname = current_database()"
)
_WRITE = re.compile(r"\s*(INSERT INTO|UPDATE|DELETE FROM)\s+\"?(\w+)", re.IGNORECASE)
_LOCK = "UPDATE task"

_GOES_FIRST: ContextVar[bool] = ContextVar("goes_first", default=False)
"""Whether a statement is of the first request of ``in_turn``, in whatever task it is sent."""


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

    Another transaction must already hold the lock and send nothing until this returns. Others may
    wait for it already; then it returns once there is one more. Which of them gets the lock first
    is not known.

    Args:
        engine: An engine on the test database, to look at who waits on PostgreSQL.
        request: The request to hold back.
        patience: How long it may take to get to the lock.

    Returns:
        The running request, not done; the caller releases the lock and awaits it.
    """
    already = 0
    if engine.dialect.name != "sqlite":
        async with engine.connect() as probe:
            already = await waiting_requests(probe)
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
                await until_one_waits(engine, patience, besides=already)
            if running.done():
                pytest.fail("the request went on although the task's lock was held")
        except BaseException:
            running.cancel()
            await asyncio.gather(running, return_exceptions=True)
            raise
    return running


async def waiting_requests(probe: AsyncConnection) -> int:
    """Return how many requests PostgreSQL shows waiting for a lock now."""
    found: int = await probe.scalar(_WAITING) or 0
    await probe.rollback()
    return found


async def until_one_waits(
    engine: AsyncEngine, patience: float = WAIT_SECONDS, *, besides: int = 0
) -> None:
    """Return once PostgreSQL shows a request waiting for a lock; fail when none ever does.

    Args:
        engine: An engine on the test database.
        patience: How long it may take.
        besides: How many were waiting before, who do not count.
    """
    deadline = asyncio.get_running_loop().time() + patience
    async with engine.connect() as probe:
        while await waiting_requests(probe) <= besides:
            if asyncio.get_running_loop().time() > deadline:
                pytest.fail("no request ever waited for the task's lock")
            await asyncio.sleep(0.02)


@asynccontextmanager
async def _stopped_at_the_lock() -> AsyncIterator[asyncio.Event]:
    """Stop the first request once it has locked a task, and let it go on at the end.

    Yields:
        What is set when it has the lock.
    """
    locked, go_on, gone_on = asyncio.Event(), asyncio.Event(), asyncio.Event()

    def stop(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        write = _WRITE.match(statement)
        is_lock = write is not None and write.group(2) == Task.__tablename__
        if is_lock and _GOES_FIRST.get() and not locked.is_set():
            locked.set()
            try:
                await_only(go_on.wait())
            finally:
                gone_on.set()

    event.listen(Engine, "after_cursor_execute", stop)
    try:
        yield locked
    finally:
        go_on.set()
        if locked.is_set():
            # The listeners may not change while one of them is held up.
            await gone_on.wait()
        event.remove(Engine, "after_cursor_execute", stop)


async def in_turn[A, B](
    engine: AsyncEngine, first: Coroutine[Any, Any, A], second: Coroutine[Any, Any, B]
) -> tuple[asyncio.Task[A], asyncio.Task[B]]:
    """Let ``first`` lock the task and go on only once ``second`` stands at that lock.

    So both have read what they read before either has written, and the order is known on both
    databases.

    Args:
        engine: An engine on the test database.
        first: The request that gets the lock.
        second: The request that waits for it.

    Returns:
        Both requests, running; the caller awaits them.
    """
    context = copy_context()
    context.run(_GOES_FIRST.set, True)
    async with _stopped_at_the_lock() as locked:
        leading = asyncio.create_task(first, context=context)
        has_locked = asyncio.create_task(locked.wait())
        try:
            either: set[asyncio.Future[Any]] = {leading, has_locked}
            await asyncio.wait(either, timeout=WAIT_SECONDS, return_when=asyncio.FIRST_COMPLETED)
            if not locked.is_set():
                second.close()
                pytest.fail(
                    "the first request ended without locking the task"
                    if leading.done()
                    else f"the first request did not lock the task within {WAIT_SECONDS} seconds"
                )
            following = await start_waiting(engine, second)
        except BaseException:
            leading.cancel()
            await asyncio.gather(leading, return_exceptions=True)
            raise
        finally:
            has_locked.cancel()
    return leading, following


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


@asynccontextmanager
async def held_unit(
    engine: AsyncEngine, task_id: uuid.UUID, slot: uuid.UUID
) -> AsyncIterator[None]:
    """Hold what a review and a ruling lock on another connection, and give it back unchanged."""
    unit, assignment, member = AnnotationReviewUnit, TaskAnnotationAssignment, TaskMembership
    async with engine.connect() as conn:
        await conn.execute(touch(task_id))
        await conn.execute(
            select(member.id).where(member.task_id == task_id).with_for_update(key_share=True)
        )
        await conn.execute(select(assignment.id).where(assignment.id == slot).with_for_update())
        await conn.execute(
            update(unit)
            .where(unit.assignment_id == slot)
            .values(review_version=unit.review_version)
        )
        yield
        await conn.rollback()
