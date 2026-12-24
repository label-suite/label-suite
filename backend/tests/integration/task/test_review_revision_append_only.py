"""Reviews that were sent can only be added to (annotation-review-assignment D8).

Covers the spec ``review-unit-state`` requirement "送出過的審核內容不能改也不能刪". The database
itself refuses, whatever sends the change, so the statements go around the application on purpose.
The SQLite test has a file of its own and runs in both rounds; the PostgreSQL one needs the server.
"""

import json
import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import insert, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import DatabaseSettings
from app.core.db import create_engine
from app.modules.task.models import AnnotationReviewRevision
from tests.conftest import TEST_DATABASE_URL, run_alembic
from tests.integration.annotation_work_rows import WHEN, WorkChain, write_chain
from tests.integration.review_rows import add_reviewer, revision_row, store, unit_row

pytestmark = pytest.mark.integration

TABLE = AnnotationReviewRevision.__tablename__
APPEND_ONLY = f"{TABLE} is append-only"


async def _reviewed(engine: AsyncEngine) -> WorkChain:
    """Write a unit that was reviewed once, with the review that was sent."""
    chain = await write_chain(engine, "append-only-review@example.test", dataset=True)
    reviewer = await add_reviewer(engine, chain.scope, "reviewer@example.test")
    unit = unit_row(chain, reviewer_membership_id=reviewer, review_version=1, reviewed_at=WHEN)
    await store(engine, "annotation_review_unit", unit)
    await store(engine, TABLE, revision_row(chain))
    return chain


async def _rows(engine: AsyncEngine) -> list[Any]:
    table = AnnotationReviewRevision.__table__
    async with engine.connect() as conn:
        rows = (await conn.execute(select(table).order_by(table.c.version))).all()
    return [tuple(row) for row in rows]


async def _refused(engine: AsyncEngine, statement: Any, values: dict[str, Any]) -> None:
    with pytest.raises(IntegrityError, match=APPEND_ONLY):
        async with engine.begin() as conn:
            await conn.execute(statement, values)


@pytest.fixture
async def lite_engine(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield a SQLite file of its own at head."""
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "own.db"))
    try:
        await run_alembic(engine, "upgrade", "head")
        yield engine
    finally:
        await engine.dispose()


def _as_sqlite(value: Any) -> Any:
    """Return ``value`` the way the model's column types write it."""
    if isinstance(value, uuid.UUID):
        return value.hex
    if isinstance(value, dict):
        return json.dumps(value)
    return value if isinstance(value, int) else value.replace(tzinfo=None).isoformat(" ")


async def test_sqlite_refuses_to_change_delete_or_replace_a_review(
    lite_engine: AsyncEngine,
) -> None:
    """Scenario: 兩種資料庫都拒絕改動審核內容 (SQLite)."""
    chain = await _reviewed(lite_engine)
    before = await _rows(lite_engine)
    async with lite_engine.connect() as conn:
        rowid = (await conn.execute(text(f"SELECT rowid FROM {TABLE}"))).scalar_one()  # noqa: S608

    for sql in (f"UPDATE {TABLE} SET answer_version = 2", f"DELETE FROM {TABLE}"):  # noqa: S608
        await _refused(lite_engine, text(sql), {})
    replace = insert(AnnotationReviewRevision).prefix_with("OR REPLACE")
    await _refused(lite_engine, replace, revision_row(chain, 2, id=before[0][0]))
    await _refused(lite_engine, replace, revision_row(chain, 1))
    # Only the hidden row number is the old one: every key the table declares is new.
    fresh = {key: _as_sqlite(value) for key, value in revision_row(chain, 2).items()}
    columns, marks = ", ".join(fresh), ", ".join(f":{key}" for key in fresh)
    by_rowid = f"INSERT OR REPLACE INTO {TABLE} (rowid, {columns}) VALUES (:rowid, {marks})"  # noqa: S608
    await _refused(lite_engine, text(by_rowid), fresh | {"rowid": rowid})

    assert await _rows(lite_engine) == before
    await store(lite_engine, TABLE, revision_row(chain, 2))
    after = await _rows(lite_engine)
    assert (after[:1], len(after)) == (before, 2)


@pytest.mark.postgres
@pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)")
async def test_postgresql_refuses_to_change_delete_or_truncate_a_review(
    work_engine: AsyncEngine,
) -> None:
    """Scenario: 兩種資料庫都拒絕改動審核內容 (PostgreSQL)."""
    chain = await _reviewed(work_engine)
    before = await _rows(work_engine)

    for sql in (
        f"UPDATE {TABLE} SET answer_version = 2",  # noqa: S608
        f"DELETE FROM {TABLE}",  # noqa: S608
        f"TRUNCATE {TABLE}",
        "TRUNCATE annotation_review_unit CASCADE",
    ):
        await _refused(work_engine, text(sql), {})

    assert await _rows(work_engine) == before
    await store(work_engine, TABLE, revision_row(chain, 2))
    after = await _rows(work_engine)
    assert (after[:1], len(after)) == (before, 2)
