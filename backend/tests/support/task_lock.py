"""Overlap a request with another transaction that holds a task's lock.

``held_task`` keeps a transaction open that locked the task's row the way every member change
does; ``until_one_waits`` returns once a request waits for it. On PostgreSQL the wait is read
from ``pg_stat_activity``; SQLite has one write lock for the whole file and no view of who
waits, so there it only gives the request time to reach the lock.
"""

import asyncio
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from sqlalchemy import Update, text, update
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.clock import utc_now
from app.modules.task.models import Task

__all__ = ["WAIT_SECONDS", "held_task", "touch", "until_one_waits"]

WAIT_SECONDS = 10.0
"""How long a request may take to start waiting for the lock."""

_WAITING = text(
    "SELECT count(*) FROM pg_stat_activity"
    " WHERE wait_event_type = 'Lock' AND datname = current_database()"
)


async def until_one_waits(engine: AsyncEngine) -> None:
    """Return once a request waits for the lock; on PostgreSQL fail when none ever does."""
    if engine.dialect.name == "sqlite":
        await asyncio.sleep(0.5)
        return
    deadline = asyncio.get_running_loop().time() + WAIT_SECONDS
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
