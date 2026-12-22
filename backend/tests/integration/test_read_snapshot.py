"""``read_snapshot`` of ``app/core/db.py``: one state to read, and never a lost write.

The table is this file's own. That several reads see one state is tested where it matters,
with the task overview (``tests/integration/task/test_task_overview_snapshot.py``).
"""

import asyncio
from collections.abc import AsyncIterator
from typing import Any

import pytest
from sqlalchemy import event, insert, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.util import await_only

from app.core.db import create_sessionmaker, read_snapshot
from tests.conftest import TEST_DATABASE_URL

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


STATEMENTS = (
    ("PRAGMA query_only = ON", "BEGIN", "SELECT read_snapshot_note", "PRAGMA query_only = OFF")
    if TEST_DATABASE_URL is None
    else ("SELECT read_snapshot_note",)
)
"""What a snapshot sends, in order. PostgreSQL opens its transaction with the first read."""


async def _broken_off_at(engine: AsyncEngine, statement: str, moment: str, how: str) -> None:
    """End a snapshot at ``statement``, before or after the driver ran it.

    ``how`` is ``cancelled``, as a request is while it waits there, or ``failed``.
    """
    reached = asyncio.Event()

    def pause(_conn: Any, _cursor: Any, sent: str, *_: Any) -> None:
        if sent.startswith(statement) and not reached.is_set():
            reached.set()
            if how == "failed":
                raise ConnectionResetError("made up")
            await_only(asyncio.Event().wait())

    async def reading() -> None:
        async with create_sessionmaker(engine)() as session, read_snapshot(session):
            await session.execute(select(Note.id))

    event.listen(engine.sync_engine, moment, pause)
    try:
        task = asyncio.create_task(reading())
        await asyncio.wait_for(reached.wait(), 10)
        if how == "cancelled":
            task.cancel()
        expected = asyncio.CancelledError if how == "cancelled" else ConnectionResetError
        with pytest.raises(expected):
            await task
    finally:
        event.remove(engine.sync_engine, moment, pause)


@pytest.mark.parametrize("how", ["cancelled", "failed"])
@pytest.mark.parametrize("moment", ["before_cursor_execute", "after_cursor_execute"])
@pytest.mark.parametrize("statement", STATEMENTS)
async def test_a_snapshot_broken_off_leaves_no_read_only_connection_in_the_pool(
    notes: AsyncEngine, statement: str, moment: str, how: str
) -> None:
    """Whatever was sent when the snapshot broke off, the pool's next user can write."""
    await _broken_off_at(notes, statement, moment, how)

    async with notes.begin() as first, notes.connect() as second:
        await first.execute(insert(Note).values(id=1, name="kept"))
        if notes.dialect.name == "sqlite":
            for connection in (first, second):
                assert await connection.scalar(text("PRAGMA query_only")) == 0
        else:
            assert await second.scalar(text("SHOW transaction_read_only")) == "off"
            assert await second.scalar(text("SHOW transaction_isolation")) == "read committed"

    assert await _names(notes) == ["kept"]
