"""Integration tests for the revision that adds ``public_column_facts`` (annotation-answering 2.2).

Covers the three scenarios of the spec ``database-migration`` 「整欄紀錄的欄位在兩種資料庫上可升
可降」 on SQLite and PostgreSQL, with a sealed and a draft version in the tables. The column
itself is in ``test_dataset_schema.py`` and that it never changes once sealed in
``test_sealed_immutable.py``.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, column, delete, inspect, select, table, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.dataset.models import DatasetImportBatch, DatasetItem
from tests.conftest import alembic_config, run_alembic
from tests.integration.conftest import clear_accounts
from tests.integration.dataset_rows import DATASET_TABLES, DatasetRows, write_user, write_version

pytestmark = pytest.mark.integration

BEFORE = "b4e8d1c60a27"
REVISION = "c6f2a9d41b73"
TABLE = "dataset_import_batch"
COLUMN = "public_column_facts"
FACTS = {"text": {"shape": "label", "complete": True, "sound": True, "objects": False}}


def test_the_revision_sits_on_the_annotation_history() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == BEFORE


@pytest.fixture
async def before_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database empty at the revision before and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", BEFORE)
    try:
        yield db_engine
    finally:
        await run_alembic(db_engine, "upgrade", "head")
        await clear_accounts(db_engine)


async def _write(engine: AsyncEngine) -> tuple[DatasetRows, DatasetRows]:
    """Write a sealed and a draft version with one batch each."""
    user_id = await write_user(engine, "column-facts@example.test")
    return (
        await write_version(engine, user_id, sealed=True),
        await write_version(engine, user_id),
    )


def _shape(connection: Connection) -> tuple[dict[str, set[str]], set[str]]:
    """Return the columns, constraints and indexes of every table, and every trigger."""
    inspector = inspect(connection)
    parts = {
        name: {
            str(part)
            for part in (
                *((c["name"], str(c["type"]), c["nullable"]) for c in inspector.get_columns(name)),
                inspector.get_pk_constraint(name),
                *inspector.get_foreign_keys(name),
                *inspector.get_unique_constraints(name),
                *inspector.get_check_constraints(name),
                *((i["name"], i["column_names"], i["unique"]) for i in inspector.get_indexes(name)),
            )
        }
        for name in inspector.get_table_names()
    }
    if connection.dialect.name == "sqlite":
        query = "SELECT name || sql FROM sqlite_master WHERE type = 'trigger'"
    else:
        query = "SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal"
    return parts, set(connection.execute(text(query)).scalars())


async def _state(engine: AsyncEngine) -> tuple[dict[str, set[str]], set[str]]:
    async with engine.connect() as conn:
        return await conn.run_sync(_shape)


async def _rows(engine: AsyncEngine) -> dict[str, list[dict[str, Any]]]:
    """Return every dataset row by column, without the column of this revision."""
    async with engine.connect() as conn:
        return {
            name: sorted(
                (
                    {key: value for key, value in row.items() if key != COLUMN}
                    for row in (
                        await conn.execute(select(text("*")).select_from(table(name)))
                    ).mappings()
                ),
                key=str,
            )
            for name in DATASET_TABLES
        }


async def _facts(engine: AsyncEngine) -> dict[uuid.UUID, Any]:
    async with engine.connect() as conn:
        rows = await conn.execute(
            select(DatasetImportBatch.id, DatasetImportBatch.public_column_facts)
        )
        return {batch_id: facts for batch_id, facts in rows}


async def _is_protected(engine: AsyncEngine, sealed: DatasetRows) -> None:
    """Try to change the sealed batch and to delete its items."""
    batch = DatasetImportBatch.id == sealed.batch_id
    for statement in (
        update(DatasetImportBatch).where(batch).values(item_count=9),
        update(DatasetImportBatch).where(batch).values(public_column_facts=FACTS),
        delete(DatasetItem).where(DatasetItem.id == sealed.bare_item_id),
    ):
        with pytest.raises(IntegrityError, match="sealed dataset version never changes"):
            async with engine.begin() as conn:
                await conn.execute(statement)


async def test_the_upgrade_keeps_sealed_datasets_as_they_are(before_engine: AsyncEngine) -> None:
    """Scenario: 有已定版的資料也能升級."""
    sealed, draft = await _write(before_engine)
    shapes, triggers = await _state(before_engine)
    rows = await _rows(before_engine)

    await run_alembic(before_engine, "upgrade", REVISION)

    upgraded, still = await _state(before_engine)
    assert upgraded[TABLE] - shapes[TABLE] == {str((COLUMN, "JSON", True))}
    assert {**upgraded, TABLE: shapes[TABLE]} == shapes
    assert shapes[TABLE] < upgraded[TABLE]
    assert still == triggers
    assert await _rows(before_engine) == rows
    assert await _facts(before_engine) == {sealed.batch_id: None, draft.batch_id: None}


async def test_the_column_goes_and_comes_back_empty(before_engine: AsyncEngine) -> None:
    """Scenarios: 整欄紀錄的欄位可以還原再升級, 升降之後保護還在."""
    sealed, draft = await _write(before_engine)
    before = await _state(before_engine)
    rows = await _rows(before_engine)
    await run_alembic(before_engine, "upgrade", REVISION)
    upgraded = await _state(before_engine)
    async with before_engine.begin() as conn:
        await conn.execute(
            update(DatasetImportBatch)
            .where(DatasetImportBatch.id == draft.batch_id)
            .values(public_column_facts=FACTS)
        )
    await _is_protected(before_engine, sealed)

    await run_alembic(before_engine, "downgrade", BEFORE)
    downgraded, kept = await _state(before_engine), await _rows(before_engine)
    await run_alembic(before_engine, "upgrade", REVISION)

    assert downgraded == before
    assert kept == rows
    assert await _state(before_engine) == upgraded
    assert await _rows(before_engine) == rows
    assert await _facts(before_engine) == {sealed.batch_id: None, draft.batch_id: None}
    await _is_protected(before_engine, sealed)


async def test_a_failure_after_the_downgrade_brings_the_column_back(
    before_engine: AsyncEngine,
) -> None:
    """A revision below refuses to go down with a dataset; nothing is left half done."""
    await _write(before_engine)
    await run_alembic(before_engine, "upgrade", REVISION)
    upgraded = await _state(before_engine)

    with pytest.raises(RuntimeError, match="sealed versions must be kept"):
        await run_alembic(before_engine, "downgrade", "e2c94b7d10a6")

    assert await _state(before_engine) == upgraded
    async with before_engine.connect() as conn:
        version = select(column("version_num")).select_from(table("alembic_version"))
        assert await conn.scalar(version) == REVISION
