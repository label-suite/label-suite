"""``read_snapshot`` of ``app/core/db.py``: one state to read, and never a lost write.

The table is this file's own. That several reads see one state is tested where it matters,
with the task overview (``tests/integration/task/test_task_overview_snapshot.py``).
"""

from collections.abc import AsyncIterator

import pytest
from sqlalchemy import insert, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.core.db import create_sessionmaker, read_snapshot

pytestmark = pytest.mark.integration


class LocalBase(DeclarativeBase):
    """Keeps the table out of the app's metadata."""


class Note(LocalBase):
    """A row to write and to lose."""

    __tablename__ = "read_snapshot_note"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str]


@pytest.fixture
async def notes(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Create the table on the test database and always drop it."""
    async with db_engine.begin() as conn:
        await conn.run_sync(LocalBase.metadata.drop_all)
        await conn.run_sync(LocalBase.metadata.create_all)
    try:
        yield db_engine
    finally:
        async with db_engine.begin() as conn:
            await conn.run_sync(LocalBase.metadata.drop_all)


async def test_a_read_snapshot_ends_with_its_block(
    notes: AsyncEngine,
) -> None:
    """It opens a transaction of its own and leaves neither it nor its isolation behind.

    What it is for is tested with the overview (``test_task_overview_snapshot.py``).
    """
    sessions = create_sessionmaker(notes)
    level = text("SHOW transaction_isolation")
    postgres = notes.dialect.name == "postgresql"
    async with sessions() as session:
        await session.execute(select(1))
        async with read_snapshot(session):
            assert await session.scalar(select(1)) == 1
            if postgres:
                assert await session.scalar(level) == "repeatable read"
            assert session.in_transaction()
        assert not session.in_transaction()
        if postgres:
            assert await session.scalar(level) == "read committed"
    async with sessions() as session:
        with pytest.raises(LookupError):
            async with read_snapshot(session):
                raise LookupError
        assert not session.in_transaction()


async def _names(engine: AsyncEngine) -> list[str]:
    async with engine.connect() as conn:
        rows = await conn.execute(select(Note.name).order_by(Note.id))
        return list(rows.scalars())


@pytest.mark.parametrize("kind", ["flushed object", "unflushed object", "execute"])
async def test_a_read_snapshot_refuses_a_session_that_has_written(
    notes: AsyncEngine, kind: str
) -> None:
    """Entering would roll the write back, so it is refused and the write can be committed."""
    async with create_sessionmaker(notes)() as session:
        if kind == "execute":
            await session.execute(insert(Note).values(id=1, name="kept"))
        else:
            session.add(Note(id=1, name="kept"))
            if kind == "flushed object":
                await session.flush()

        with pytest.raises(RuntimeError, match="read_snapshot: the session has written"):
            async with read_snapshot(session):
                pytest.fail("the block ran")
        await session.commit()

    assert await _names(notes) == ["kept"]


@pytest.mark.parametrize("kind", ["execute", "flushed object", "unflushed object"])
async def test_a_write_inside_a_read_snapshot_fails(notes: AsyncEngine, kind: str) -> None:
    """The database refuses it, and the same connection writes again afterwards."""
    async with create_sessionmaker(notes)() as session:
        with pytest.raises(DBAPIError, match=r"(?i)read-?only"):
            async with read_snapshot(session):
                if kind == "execute":
                    await session.execute(insert(Note).values(id=1, name="lost"))
                else:
                    session.add(Note(id=1, name="lost"))
                    if kind == "flushed object":
                        await session.flush()
        assert not session.in_transaction()

        await session.execute(insert(Note).values(id=2, name="kept"))
        await session.commit()
        await _read_and_fail(session)
        await session.execute(insert(Note).values(id=3, name="kept too"))
        await session.commit()

    assert await _names(notes) == ["kept", "kept too"]


async def _read_and_fail(session: AsyncSession) -> None:
    """Leave a snapshot through an error of the caller's own."""
    with pytest.raises(LookupError):
        async with read_snapshot(session):
            await session.execute(select(Note.id))
            raise LookupError
