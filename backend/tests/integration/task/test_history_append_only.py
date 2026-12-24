"""Integration tests that history events can only be appended (annotation-history D8).

Covers the spec ``annotation-history`` requirement "歷程事件只能追加". The database itself refuses
every change, whatever sends it, so the statements here go around the application on purpose.
The SQLite test has a file of its own and runs in both rounds; the PostgreSQL one needs the
server.
"""

import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import insert, select, text
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.config import DatabaseSettings
from app.core.db import create_engine
from app.modules.task.models import AnnotationHistoryEvent
from tests.conftest import TEST_DATABASE_URL, run_alembic
from tests.integration.annotation_work_rows import WHEN, WorkChain, history_row, write_chain

pytestmark = pytest.mark.integration

APPEND_ONLY = "annotation_history_event is append-only"
TABLE = AnnotationHistoryEvent.__tablename__


@dataclass(frozen=True)
class Stored:
    """The one event in the database, the slot it is on and its hidden row number."""

    chain: WorkChain
    event_id: uuid.UUID

    def new_row(self, event_no: int, **overrides: Any) -> dict[str, Any]:
        """Return a valid further event of the same slot."""
        chain = self.chain
        return history_row(
            chain.scope,
            chain.run_id,
            chain.assignment_id,
            event_no=event_no,
            occurred_at=WHEN,
            reason="replaced",
            **overrides,
        )


async def _rows(engine: AsyncEngine) -> list[Any]:
    history = AnnotationHistoryEvent.__table__
    async with engine.connect() as conn:
        rows = (await conn.execute(select(history).order_by(history.c.event_no))).all()
    return [tuple(row) for row in rows]


async def _store_event(engine: AsyncEngine) -> Stored:
    chain = await write_chain(engine, "append-only@example.test", dataset=True)
    async with engine.connect() as conn:
        event_id = (await conn.execute(select(AnnotationHistoryEvent.id))).scalar_one()
    return Stored(chain=chain, event_id=event_id)


async def _refused(engine: AsyncEngine, statement: Any, values: dict[str, Any]) -> None:
    with pytest.raises(IntegrityError, match=APPEND_ONLY):
        async with engine.begin() as conn:
            await conn.execute(statement, values)


async def _refused_through_the_model(engine: AsyncEngine, event_id: uuid.UUID) -> None:
    """Change and delete the event through the ORM, as application code would."""
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as db:
        event = await db.get_one(AnnotationHistoryEvent, event_id)
        event.reason = "changed"
        with pytest.raises(IntegrityError, match=APPEND_ONLY):
            await db.commit()
    async with sessions() as db:
        await db.delete(await db.get_one(AnnotationHistoryEvent, event_id))
        with pytest.raises(IntegrityError, match=APPEND_ONLY):
            await db.commit()


@pytest.fixture
async def lite_engine(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield a SQLite file of its own at head."""
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "own.db"))
    try:
        await run_alembic(engine, "upgrade", "head")
        yield engine
    finally:
        await engine.dispose()


async def test_sqlite_refuses_to_change_or_delete_an_event(lite_engine: AsyncEngine) -> None:
    """SQLite 拒絕修改與刪除."""
    stored = await _store_event(lite_engine)
    before = await _rows(lite_engine)
    await _refused_through_the_model(lite_engine, stored.event_id)
    async with lite_engine.connect() as conn:
        rowid = (await conn.execute(text(f"SELECT rowid FROM {TABLE}"))).scalar_one()  # noqa: S608

    raw = (
        f"UPDATE {TABLE} SET reason = 'changed'",  # noqa: S608
        f"UPDATE OR REPLACE {TABLE} SET event_no = 1",  # noqa: S608
        f"DELETE FROM {TABLE}",  # noqa: S608
    )
    for sql in raw:
        await _refused(lite_engine, text(sql), {})
    replace = insert(AnnotationHistoryEvent).prefix_with("OR REPLACE")
    await _refused(lite_engine, replace, stored.new_row(2, id=stored.event_id))
    await _refused(lite_engine, replace, stored.new_row(1))
    # Only the hidden row number is the old one: every key the table declares is new.
    fresh = {key: _as_sqlite(value) for key, value in stored.new_row(2).items()}
    columns, marks = ", ".join(fresh), ", ".join(f":{key}" for key in fresh)
    by_rowid = f"INSERT OR REPLACE INTO {TABLE} (rowid, {columns}) VALUES (:rowid, {marks})"  # noqa: S608
    await _refused(lite_engine, text(by_rowid), fresh | {"rowid": rowid})

    assert await _rows(lite_engine) == before
    async with lite_engine.begin() as conn:
        await conn.execute(insert(AnnotationHistoryEvent), [stored.new_row(2)])
    assert (await _rows(lite_engine))[:1] == before
    assert len(await _rows(lite_engine)) == 2


def _as_sqlite(value: Any) -> Any:
    """Return ``value`` the way the model's column types write it."""
    if isinstance(value, uuid.UUID):
        return value.hex
    return value.replace(tzinfo=None).isoformat(" ") if value is WHEN else value


@pytest.mark.postgres
@pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)")
async def test_postgresql_refuses_to_change_delete_or_truncate(work_engine: AsyncEngine) -> None:
    """PostgreSQL 拒絕修改、刪除與清空."""
    stored = await _store_event(work_engine)
    before = await _rows(work_engine)
    await _refused_through_the_model(work_engine, stored.event_id)

    for sql in (
        f"UPDATE {TABLE} SET reason = 'changed'",  # noqa: S608
        f"DELETE FROM {TABLE}",  # noqa: S608
        f"TRUNCATE {TABLE}",
        f"TRUNCATE {TABLE} CASCADE",
    ):
        await _refused(work_engine, text(sql), {})
    upsert = postgresql_insert(AnnotationHistoryEvent).on_conflict_do_update(
        index_elements=["id"], set_={"reason": "changed"}
    )
    await _refused(work_engine, upsert, stored.new_row(2, id=stored.event_id))

    assert await _rows(work_engine) == before
    async with work_engine.begin() as conn:
        await conn.execute(insert(AnnotationHistoryEvent), [stored.new_row(2)])
    assert (await _rows(work_engine))[:1] == before
    assert len(await _rows(work_engine)) == 2
