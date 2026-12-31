"""Rulings and final answers can only be added to (annotation-arbitration D2, D6).

Covers the spec ``database-migration`` scenario 「升到最新後擋得住第二張票」. The database itself
refuses, whatever sends the change, so the statements go around the application on purpose. The
SQLite test has a file of its own and runs in both rounds; the PostgreSQL one needs the server.
"""

from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import insert, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import DatabaseSettings
from app.core.db import create_engine
from app.modules.task.models.rulings import AnnotationArbitrationVote, AnnotationFinalAnswer
from tests.conftest import TEST_DATABASE_URL, migrate_to_head
from tests.integration.ruling_rows import (
    FINAL,
    VOTE,
    Disputed,
    final_row,
    rule,
    vote_row,
    write_disputed,
)

pytestmark = pytest.mark.integration

MODELS = {VOTE: AnnotationArbitrationVote, FINAL: AnnotationFinalAnswer}
CHANGES = {VOTE: "choice = 'neither'", FINAL: "payload = '{}'"}


@pytest.fixture
async def lite_engine(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield a SQLite file of its own at head."""
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "own.db"))
    try:
        await migrate_to_head(engine)
        yield engine
    finally:
        await engine.dispose()


async def _ruled(engine: AsyncEngine) -> Disputed:
    unit = await write_disputed(engine, "append-only-ruling")
    async with engine.begin() as conn:
        await rule(conn, unit, settle=True)
    return unit


async def _rows(engine: AsyncEngine) -> dict[str, list[Any]]:
    async with engine.connect() as conn:
        return {
            name: [tuple(row) for row in await conn.execute(select(model.__table__))]
            for name, model in MODELS.items()
        }


async def _refused(engine: AsyncEngine, name: str, statement: Any) -> None:
    with pytest.raises(IntegrityError, match=f"{name} is append-only"):
        async with engine.begin() as conn:
            await conn.execute(statement)


async def test_sqlite_refuses_to_change_delete_or_replace(lite_engine: AsyncEngine) -> None:
    unit = await _ruled(lite_engine)
    before = await _rows(lite_engine)
    old = before[VOTE][0][0]

    for name in MODELS:
        await _refused(lite_engine, name, text(f"UPDATE {name} SET {CHANGES[name]}"))  # noqa: S608
        await _refused(lite_engine, name, text(f"DELETE FROM {name}"))  # noqa: S608
    replace = {
        name: insert(model).prefix_with("OR REPLACE").values for name, model in MODELS.items()
    }
    for row in (
        vote_row(unit, 2, id=old),
        vote_row(unit, 2, item_key='["item",1]'),
        vote_row(unit, 1, item_key="another"),
    ):
        await _refused(lite_engine, VOTE, replace[VOTE](row))
    await _refused(lite_engine, FINAL, replace[FINAL](final_row(unit)))
    # Only the hidden row number is the old one: every key the table declares is new.
    other = await write_disputed(lite_engine, "same-row-number")
    for name, fresh in ((VOTE, vote_row(other)), (FINAL, final_row(other))):
        async with lite_engine.connect() as conn:
            rowid = await conn.scalar(text(f"SELECT rowid FROM {name}"))  # noqa: S608
        values = replace[name](fresh).compile(dialect=lite_engine.dialect)
        sql = str(values).replace("(", "(rowid, ", 1).replace("VALUES (", "VALUES (?, ", 1)
        kinds = MODELS[name].__table__.c
        bound = [
            process(value) if process else value
            for key in values.positiontup or ()
            for value in [values.params[key]]
            for process in [kinds[key].type.bind_processor(lite_engine.dialect)]
        ]
        with pytest.raises(IntegrityError, match=f"{name} is append-only"):
            async with lite_engine.begin() as conn:
                await conn.exec_driver_sql(sql, (rowid, *bound))

    assert await _rows(lite_engine) == before
    async with lite_engine.begin() as conn:
        await rule(conn, other, settle=True)
    assert [len(rows) for rows in (await _rows(lite_engine)).values()] == [2, 2]


@pytest.mark.postgres
@pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)")
async def test_postgresql_refuses_to_change_delete_or_truncate(work_engine: AsyncEngine) -> None:
    await _ruled(work_engine)
    before = await _rows(work_engine)

    for name in MODELS:
        for sql in (
            f"UPDATE {name} SET {CHANGES[name]}",  # noqa: S608
            f"DELETE FROM {name}",  # noqa: S608
            f"TRUNCATE {name} CASCADE",
        ):
            await _refused(work_engine, name, text(sql))
    with pytest.raises(IntegrityError, match="is append-only"):
        async with work_engine.begin() as conn:
            await conn.execute(text("TRUNCATE annotation_review_unit CASCADE"))

    assert await _rows(work_engine) == before
