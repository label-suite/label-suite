"""A resolved exception can only be added (final-exceptions D2).

Covers the spec ``database-migration`` scenario 「升到最新後擋得住不合的收尾」. The database itself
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
from app.modules.task.models.exceptions import AnnotationExceptionResolution
from tests.conftest import TEST_DATABASE_URL, migrate_to_head
from tests.integration.exception_rows import RESOLUTION, resolution_row, write_undecided
from tests.integration.review_rows import store

pytestmark = pytest.mark.integration

CHANGES = (
    f"UPDATE {RESOLUTION} SET action = 'exclude'",  # noqa: S608
    f"UPDATE {RESOLUTION} SET batch_no = batch_no",  # noqa: S608
    f"DELETE FROM {RESOLUTION}",  # noqa: S608
)


@pytest.fixture
async def lite_engine(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield a SQLite file of its own at head."""
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "own.db"))
    try:
        await migrate_to_head(engine)
        yield engine
    finally:
        await engine.dispose()


async def _rows(engine: AsyncEngine) -> list[Any]:
    async with engine.connect() as conn:
        rows = await conn.execute(select(AnnotationExceptionResolution.__table__))
        return [tuple(row) for row in rows]


async def _refused(engine: AsyncEngine, statement: Any) -> None:
    with pytest.raises(IntegrityError, match=f"{RESOLUTION} is append-only"):
        async with engine.begin() as conn:
            await conn.execute(statement)


async def test_sqlite_refuses_to_change_delete_or_replace(lite_engine: AsyncEngine) -> None:
    left = await write_undecided(lite_engine, "append-only")
    await store(lite_engine, RESOLUTION, resolution_row(left))
    before = await _rows(lite_engine)

    for sql in CHANGES:
        await _refused(lite_engine, text(sql))
    replace = insert(AnnotationExceptionResolution).prefix_with("OR REPLACE")
    await _refused(lite_engine, replace.values(resolution_row(left, batch_no=2, id=before[0][0])))
    await _refused(lite_engine, replace.values(resolution_row(left, action="exclude")))
    # Only the hidden row number is the old one: every key the table declares is new.
    columns = "task_id, run_id, assignment_id, vote_id, action, reason, request_digest"
    columns += ", resolved_by_membership_id, resolved_at"
    by_rowid = (
        f"INSERT OR REPLACE INTO {RESOLUTION} (rowid, id, batch_no, {columns})"  # noqa: S608
        f" SELECT rowid, 'another', 2, {columns} FROM {RESOLUTION}"
    )
    await _refused(lite_engine, text(by_rowid))

    assert await _rows(lite_engine) == before
    await store(lite_engine, RESOLUTION, resolution_row(left, batch_no=2))
    assert (await _rows(lite_engine))[:1] == before


@pytest.mark.postgres
@pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)")
async def test_postgresql_refuses_to_change_delete_or_truncate(work_engine: AsyncEngine) -> None:
    left = await write_undecided(work_engine, "append-only")
    await store(work_engine, RESOLUTION, resolution_row(left))
    before = await _rows(work_engine)

    for sql in (*CHANGES, f"TRUNCATE {RESOLUTION}"):
        await _refused(work_engine, text(sql))
    with pytest.raises(IntegrityError, match="is append-only"):
        async with work_engine.begin() as conn:
            await conn.execute(text("TRUNCATE annotation_arbitration_vote CASCADE"))

    assert await _rows(work_engine) == before
