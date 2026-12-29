"""``start_waiting`` fails when a request does not stand at the task's lock (T2).

The race tests release the first transaction once it returns, so it must not return for a
request that never asked for the lock or that had already written something else. Each case
below is such a request; the last one is a request that does wait.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from typing import Any

import pytest
from sqlalchemy import Engine, event, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.util import await_only

from app.modules.task.models import Task, TaskMembership
from tests.conftest import TEST_DATABASE_URL
from tests.factories.tasks import add_membership, add_task
from tests.support.task_list import add_creator
from tests.support.task_lock import held_task, in_turn, start_waiting, touch, waiting_requests

pytestmark = pytest.mark.integration

requires_postgres = pytest.mark.skipif(
    TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"
)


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


@contextmanager
def _late_at_the_database(marked: str) -> Iterator[None]:
    """Hold the ``UPDATE`` of a task back that sets this name: seen, but not at the database yet.

    Leave it only once that statement has gone on: the listeners may not change while one of them
    is held up.
    """

    def hold(_cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        if statement.startswith("UPDATE task") and marked in str(parameters):
            await_only(asyncio.sleep(0.3))

    event.listen(Engine, "do_execute", hold)
    try:
        yield
    finally:
        event.remove(Engine, "do_execute", hold)


async def _rename(engine: AsyncEngine, task_id: uuid.UUID, name: str, order: list[str]) -> None:
    async with engine.begin() as conn:
        await conn.execute(touch(task_id, name=name))
        order.append(name)


@pytest.mark.postgres
@requires_postgres
async def test_the_second_one_waits_as_well_when_it_is_returned(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """That somebody waits is true already because of the first one (#1353)."""
    task_id = await _task(account_db)
    order: list[str] = []

    async with held_task(migrated_engine, touch(task_id)):
        one = await start_waiting(migrated_engine, _rename(migrated_engine, task_id, "one", order))
        with _late_at_the_database("two"):
            two = await start_waiting(
                migrated_engine, _rename(migrated_engine, task_id, "two", order)
            )
        async with migrated_engine.connect() as probe:
            assert await waiting_requests(probe) == 2
    await asyncio.gather(one, two)

    assert sorted(order) == ["one", "two"]


@pytest.mark.parametrize("late", ["one", "two"])
async def test_in_turn_the_first_one_has_the_lock_before_the_second_one(
    account_db: AsyncSession, migrated_engine: AsyncEngine, late: str
) -> None:
    """Whichever of them is slow to get there: no queue of the database decides it."""
    task_id = await _task(account_db)
    order: list[str] = []

    with _late_at_the_database(late):
        one, two = await in_turn(
            migrated_engine,
            _rename(migrated_engine, task_id, "one", order),
            _rename(migrated_engine, task_id, "two", order),
        )
        await asyncio.gather(one, two)

    assert order == ["one", "two"]


async def test_a_first_one_that_never_locks_fails_the_test(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    task_id = await _task(account_db)
    second = _only_reads(migrated_engine, task_id)

    with pytest.raises(pytest.fail.Exception, match="ended without locking the task"):
        await in_turn(migrated_engine, _only_reads(migrated_engine, task_id), second)
