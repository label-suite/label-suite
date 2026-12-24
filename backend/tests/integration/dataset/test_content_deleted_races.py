"""PostgreSQL: a write that is about to use a version is waited for (#1295; 正要用到它時不刪).

SQLite has one writer for the whole file, so the two cannot overlap there.
"""

import asyncio
import uuid

import pytest
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, async_sessionmaker

from app.modules.task.models import Task, TaskRunCycle
from tests.conftest import TEST_DATABASE_URL
from tests.factories.tasks import add_task
from tests.integration.dataset_rows import (
    Replaced,
    content_deleted,
    read_rows,
    write_cycle,
    write_replaced,
)
from tests.support.task_lock import until_one_waits

pytestmark = [
    pytest.mark.integration,
    pytest.mark.postgres,
    pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"),
]


async def _delete(engine: AsyncEngine, version_id: uuid.UUID) -> None:
    async with engine.begin() as conn:
        await conn.execute(content_deleted(version_id))


async def _prepared(engine: AsyncEngine) -> tuple[Replaced, uuid.UUID]:
    """Return a replaced version and a second task that has nothing yet."""
    made = await write_replaced(engine, "about-to@example.test")
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        return made, (await add_task(db, created_by=made.old.user_id)).id


async def _use(conn: AsyncConnection, made: Replaced, second: uuid.UUID, how: str) -> None:
    if how == "a round":
        cycle = update(TaskRunCycle).values(dataset_version_id=made.old.version_id)
        await conn.execute(cycle)
    else:
        task = update(Task).where(Task.id == second)
        await conn.execute(task.values(dataset_version_id=made.old.version_id))


@pytest.mark.parametrize("how", ["a round", "a task"])
@pytest.mark.parametrize("stays", [True, False], ids=["committed", "rolled back"])
async def test_a_write_that_is_about_to_use_it_decides(
    dataset_engine: AsyncEngine, how: str, stays: bool
) -> None:
    """Scenario: 正要用到它時不刪."""
    made, second = await _prepared(dataset_engine)
    await write_cycle(dataset_engine, made.task_id, made.new.version_id)
    before = await read_rows(dataset_engine)

    async with dataset_engine.connect() as using:
        await _use(using, made, second, how)
        deleting = asyncio.create_task(_delete(dataset_engine, made.old.version_id))
        await until_one_waits(dataset_engine)
        await (using.commit() if stays else using.rollback())

    if stays:
        with pytest.raises(IntegrityError, match="a sealed dataset version never changes"):
            await deleting
        assert await read_rows(dataset_engine) == before
    else:
        await deleting
        assert await read_rows(dataset_engine) != before
