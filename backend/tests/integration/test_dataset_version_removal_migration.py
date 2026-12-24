"""Integration tests for the revision that lets a version lose its content (#1295).

Covers the spec ``database-migration`` requirement "刪除版本內容的結構在兩種資料庫上可升可降" with
real rows on both databases: up, down and up again leave everything as it was, who imported a
version is filled in, and a step that cannot be done changes nothing.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, inspect, literal_column, select, table, text, update
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.dataset.models import DatasetImportBatch, DatasetVersion
from tests.conftest import TEST_DATABASE_URL, alembic_config, run_alembic
from tests.integration.annotation_work_rows import write_chain
from tests.integration.conftest import reset_audit_schema
from tests.integration.dataset_rows import (
    WHEN,
    batch_row,
    content_deleted,
    dataset_row,
    seal,
    version_row,
    write_replaced,
    write_user,
    write_version,
)
from tests.integration.revision_rows import write_rows

pytestmark = pytest.mark.integration

REVISION = "f4b7d2c81e63"
BEFORE = "d8b4f6a21c95"
INDEX = "ix_task_run_item_dataset_item_id"
ON_SQLITE = TEST_DATABASE_URL is None


def test_the_revision_sits_on_the_guideline_confirmation() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == BEFORE


@pytest.fixture
async def engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database empty at the revision below, and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", BEFORE)
    try:
        yield db_engine
    finally:
        await reset_audit_schema(db_engine)


def _definitions(connection: Connection) -> Any:
    """Return the text of everything the database holds: tables, keys, triggers, comments."""
    if connection.dialect.name == "sqlite":
        query = "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name"
        return [tuple(row) for row in connection.execute(text(query))]
    queries = (
        "SELECT table_name, column_name, data_type, is_nullable, column_default,"
        " col_description(format('%I', table_name)::regclass, ordinal_position)"
        " FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2",
        "SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid) FROM pg_constraint"
        " WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2",
        "SELECT proname, pg_get_functiondef(oid) FROM pg_proc"
        " WHERE pronamespace = 'public'::regnamespace ORDER BY 1",
        "SELECT tgname, tgenabled, pg_get_triggerdef(oid) FROM pg_trigger"
        " WHERE NOT tgisinternal ORDER BY 1",
        "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1",
        "SELECT relname, obj_description(oid) FROM pg_class WHERE relkind = 'r'"
        " AND relnamespace = 'public'::regnamespace ORDER BY 1",
    )
    return [[tuple(row) for row in connection.execute(text(query))] for query in queries]


async def _state(engine: AsyncEngine) -> tuple[Any, dict[str, list[str]]]:
    """Return every definition and every row of every table."""
    async with engine.connect() as conn:
        definitions = await conn.run_sync(_definitions)
        names = await conn.run_sync(lambda sync: inspect(sync).get_table_names())
        rows = {}
        for name in names:
            whole: Any = select(literal_column("*")).select_from(table(name))
            rows[name] = sorted(str(tuple(row)) for row in await conn.execute(whole))
        return definitions, rows


async def _sealed_versions_refuse(engine: AsyncEngine) -> None:
    for statement in (
        update(DatasetVersion).where(DatasetVersion.state == "sealed").values(version_no=9),
        update(DatasetImportBatch).values(review_basis="Other."),
    ):
        with pytest.raises(IntegrityError, match="a sealed dataset version never changes"):
            async with engine.begin() as conn:
                await conn.execute(statement)


async def test_up_down_and_up_again_with_rows(engine: AsyncEngine) -> None:
    """Scenario: 有資料時可以升、降、再升."""
    chain = await write_chain(engine, "version-removal@example.test", dataset=True)
    async with engine.begin() as conn:
        dataset_id = await conn.scalar(select(DatasetVersion.dataset_id))
        bound = text("UPDATE task SET dataset_version_id = (SELECT id FROM dataset_version)")
        await conn.execute(bound)
    await write_version(
        engine,
        chain.scope.user_id,
        dataset_id=dataset_id,
        sealed=True,
        version_no=2,
        parent_version_id=chain.scope.dataset_version_id,
    )
    before = await _state(engine)

    await run_alembic(engine, "upgrade", REVISION)
    upgraded = await _state(engine)
    await _sealed_versions_refuse(engine)
    async with engine.connect() as conn:
        importers = await conn.scalars(select(DatasetVersion.imported_by_user_id))
        assert importers.all() == [chain.scope.user_id] * 2
        states = await conn.scalars(select(DatasetVersion.content_deleted_at))
        assert states.all() == [None, None]
    await run_alembic(engine, "downgrade", BEFORE)
    downgraded = await _state(engine)
    await _sealed_versions_refuse(engine)
    await run_alembic(engine, "upgrade", REVISION)

    assert downgraded == before
    assert await _state(engine) == upgraded
    others = {name: rows for name, rows in upgraded[1].items()}
    changed = {"dataset_version", "alembic_version"}
    assert {name for name in others if others[name] != before[1][name]} == changed
    assert INDEX not in str(before[0])
    assert INDEX in str(upgraded[0])
    await _sealed_versions_refuse(engine)


async def test_who_imported_a_version_is_filled_in(engine: AsyncEngine) -> None:
    """Scenario: 補上匯入的人: the audit record, the last review, the creator, in this order."""
    creator, first, last, sealer = [
        await write_user(engine, f"{name}@example.test")
        for name in ("creator", "first", "last", "sealer")
    ]
    audited, reviewed, bare = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    async with engine.begin() as conn:
        for version_id, reviewers in (
            (audited, (first, last)),
            (reviewed, (last, first)),
            (bare, ()),
        ):
            dataset = dataset_row(creator)
            await write_rows(conn, "dataset", [dataset])
            version = version_row(dataset["id"], creator, id=version_id)
            await write_rows(conn, "dataset_version", [version])
            # Written from the last file to the first, so the order they are read in counts.
            for ordinal, reviewer in reversed([*enumerate(reviewers, start=1)]):
                batch = batch_row(version_id, reviewer, source_ordinal=ordinal)
                await write_rows(conn, "dataset_import_batch", [batch])
            await seal(conn, version_id)
        audit = {
            "actor_user_id": sealer,
            "actor_role": "user",
            "action": "dataset_version.sealed",
            "target_type": "dataset_version",
            "target_id": str(audited),
            "payload_summary": {"version_no": 1},
            "occurred_at": WHEN,
        }
        await write_rows(conn, "audit_events", [audit])

    await run_alembic(engine, "upgrade", REVISION)

    async with engine.connect() as conn:
        found = await conn.execute(select(DatasetVersion.id, DatasetVersion.imported_by_user_id))
        assert {row.id: row.imported_by_user_id for row in found} == {
            audited: sealer,
            reviewed: first,
            bare: creator,
        }


async def test_it_does_not_step_down_over_a_version_without_content(engine: AsyncEngine) -> None:
    """Scenario: 有內容已刪除的版本時拒絕降版."""
    await run_alembic(engine, "upgrade", REVISION)
    for number in range(2):
        made = await write_replaced(engine, f"gone-{number}@example.test")
        async with engine.begin() as conn:
            await conn.execute(content_deleted(made.old.version_id))
    before = await _state(engine)

    with pytest.raises(RuntimeError, match=r"2 dataset version\(s\) lost their content"):
        await run_alembic(engine, "downgrade", BEFORE)

    assert await _state(engine) == before


async def _respell(engine: AsyncEngine, *, back: bool = False) -> None:
    """Give the table another definition than the revision below left, or its own again."""
    async with engine.begin() as conn:
        if not ON_SQLITE:
            names = ["ck_dataset_version_state_allowed", "ck_dataset_version_other"]
            old, new = reversed(names) if back else names
            await conn.execute(
                text(f"ALTER TABLE dataset_version RENAME CONSTRAINT {old} TO {new}")
            )
            return
        words = ["digest_salt CHAR(64) NOT NULL", "digest_salt  CHAR(64) NOT NULL"]
        await conn.exec_driver_sql("PRAGMA writable_schema = ON")
        await conn.exec_driver_sql(
            "UPDATE sqlite_master SET sql = replace(sql, ?, ?) WHERE name = 'dataset_version'",
            tuple(reversed(words) if back else words),
        )
        await conn.exec_driver_sql("PRAGMA writable_schema = OFF")
    await engine.dispose()


async def test_a_definition_that_is_not_the_expected_one_is_left_alone(
    engine: AsyncEngine,
) -> None:
    """Scenario: 結構不是預期的樣子時不改動: found out after half of the steps, all taken back."""
    user_id = await write_user(engine, "definition@example.test")
    await write_version(engine, user_id, sealed=True)
    await _respell(engine)
    before = await _state(engine)

    reason = "is not the one revision d8b4f6a21c95 left" if ON_SQLITE else "does not exist"
    with pytest.raises((RuntimeError, DBAPIError), match=reason):
        await run_alembic(engine, "upgrade", REVISION)

    await engine.dispose()
    assert await _state(engine) == before
    if ON_SQLITE:
        async with engine.connect() as conn:
            assert (await conn.exec_driver_sql("PRAGMA integrity_check")).scalar_one() == "ok"
    await _sealed_versions_refuse(engine)
    await _respell(engine, back=True)
