"""``start_waiting`` fails when a request does not stand at the task's lock (T2).

The race tests release the first transaction once it returns, so it must not return for a
request that never asked for the lock or that had already written something else. Each case
below is such a request; the last one is a request that does wait.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import Task, TaskMembership
from tests.factories.tasks import add_membership, add_task
from tests.support.task_list import add_creator
from tests.support.task_lock import held_task, start_waiting, touch

pytestmark = pytest.mark.integration


async def _only_reads(engine: AsyncEngine, task_id: uuid.UUID) -> None:
    async with engine.connect() as conn:
        await conn.execute(select(Task.status).where(Task.id == task_id))


async def _never_gets_there(engine: AsyncEngine, task_id: uuid.UUID) -> None:
    await asyncio.sleep(60)


async def _writes_a_member_first(engine: AsyncEngine, task_id: uuid.UUID) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            update(TaskMembership)
            .where(TaskMembership.task_id == task_id)
            .values(membership_status="disabled")
        )
        await conn.execute(touch(task_id))


Request = Callable[[AsyncEngine, uuid.UUID], Awaitable[None]]


async def _task(db: AsyncSession) -> uuid.UUID:
    creator = await add_creator(db)
    task = await add_task(db, created_by=creator)
    await add_membership(db, task_id=task.id, user_id=creator)
    return task.id


@pytest.mark.parametrize(
    ("request_", "message"),
    [
        (_only_reads, "ended without asking for the task's lock"),
        (_never_gets_there, "did not ask for the task's lock within 1.0 seconds"),
        (_writes_a_member_first, "first write was UPDATE task_membership"),
    ],
)
async def test_a_request_that_is_not_at_the_lock_fails_the_test(
    account_db: AsyncSession, migrated_engine: AsyncEngine, request_: Request, message: str
) -> None:
    task_id = await _task(account_db)

    async def request() -> None:
        await request_(migrated_engine, task_id)

    async with held_task(migrated_engine, touch(task_id)):
        with pytest.raises(pytest.fail.Exception, match=message):
            await start_waiting(migrated_engine, request(), patience=1.0)


async def test_a_request_at_the_lock_is_returned_still_waiting(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    task_id = await _task(account_db)

    async def request() -> str:
        async with migrated_engine.begin() as conn:
            await conn.execute(touch(task_id))
        return "locked"

    async with held_task(migrated_engine, touch(task_id)):
        waiting = await start_waiting(migrated_engine, request())
        assert not waiting.done()

    assert await waiting == "locked"
