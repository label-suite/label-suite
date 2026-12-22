"""``bulk_write`` of ``app/core/db.py``: faster settings for one large write, and only for it.

Half the time SQLite needs for an import went into a temporary file that it wrote for every
row. What the settings are is asked of the connection itself; PostgreSQL has none of them.
"""

import asyncio
from collections.abc import AsyncIterator
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.db import bulk_write, create_sessionmaker

pytestmark = pytest.mark.integration

FAST = (2, -16_000)
"""``temp_store`` in memory, and 16 MB of cache."""


@pytest.fixture
async def notes(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Create a table of this file's own on the test database and always drop it."""
    async with db_engine.begin() as conn:
        await conn.execute(text("DROP TABLE IF EXISTS bulk_write_note"))
        await conn.execute(text("CREATE TABLE bulk_write_note (id INTEGER PRIMARY KEY)"))
    try:
        yield db_engine
    finally:
        async with db_engine.begin() as conn:
            await conn.execute(text("DROP TABLE bulk_write_note"))


async def _settings(session: AsyncSession) -> tuple[Any, ...]:
    """Return the two settings of the session's connection."""
    if session.get_bind().dialect.name != "sqlite":
        return ()
    return (
        await session.scalar(text("PRAGMA temp_store")),
        await session.scalar(text("PRAGMA cache_size")),
    )


async def _add(session: AsyncSession, number: int) -> None:
    await session.execute(text("INSERT INTO bulk_write_note VALUES (:id)"), {"id": number})


async def test_the_settings_hold_for_the_block_and_the_write_is_the_callers(
    notes: AsyncEngine,
) -> None:
    """Leaving the block neither commits nor rolls back."""
    lite = notes.dialect.name == "sqlite"
    async with create_sessionmaker(notes)() as session:
        before = await _settings(session)
        for number in (1, 2):
            async with bulk_write(session):
                await _add(session, number)
                assert await _settings(session) == (FAST if lite else ())
            assert await _settings(session) == before
            assert session.in_transaction()
            await (session.commit() if number == 1 else session.rollback())

        assert list(await session.scalars(text("SELECT id FROM bulk_write_note"))) == [1]


@pytest.mark.parametrize("how", ["failed", "cancelled"])
async def test_a_write_broken_off_leaves_no_changed_connection_in_the_pool(
    notes: AsyncEngine, how: str
) -> None:
    async with create_sessionmaker(notes)() as session:
        before = await _settings(session)

    async def writing() -> None:
        async with create_sessionmaker(notes)() as session, bulk_write(session):
            await _add(session, 1)
            if how == "failed":
                raise LookupError
            asyncio.current_task().cancel()  # type: ignore[union-attr]
            await _add(session, 2)

    expected = LookupError if how == "failed" else asyncio.CancelledError
    with pytest.raises(expected):
        await asyncio.create_task(writing())

    async with create_sessionmaker(notes)() as first, create_sessionmaker(notes)() as second:
        for session in (first, second):
            assert await _settings(session) == before
            assert not list(await session.scalars(text("SELECT id FROM bulk_write_note")))
