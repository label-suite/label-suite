"""Integration tests for the item search text revision ``d1a7c4e90b35`` (annotator-list-view 2.2).

Covers the two requirements of the spec ``database-migration`` 「標記清單搜尋用的字可升可降」 and
「搜尋用的字一個設定版本一筆只有一份」. PostgreSQL runs share one database, so those tests start
with ``downgrade base`` and end at an empty head; the interrupted runs use a SQLite file of
their own and so run the same in both rounds.
"""

import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, Select, delete, inspect, literal_column, select, table, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import DatabaseSettings
from app.core.db import create_engine
from app.modules.dataset.models import DatasetItem
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.task.models import TaskConfigVersion, TaskItemSearchText
from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import write_chain
from tests.integration.conftest import clear_accounts
from tests.integration.dataset_rows import write_version
from tests.integration.revision_rows import write_rows

pytestmark = pytest.mark.integration

BEFORE = "c3f1a9d07e52"
REVISION = "d1a7c4e90b35"
TABLE = TaskItemSearchText.__tablename__
COLUMNS = [
    "dataset_item_id",
    "config_version_id",
    "search_text",
    "named_by_id",
    "summary_count",
    "summary_count_kind",
]
NAMES = {
    "pk_task_item_search_text",
    "fk_task_item_search_text_config_version_id_task_config_version",
    "fk_task_item_search_text_dataset_item_id_dataset_item",
    "ck_task_item_search_text_summary_count_pair",
    "ix_task_item_search_text_config_version_id_dataset_item_id",
}


def test_the_revision_sits_on_the_column_facts() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == BEFORE


@pytest.fixture
async def head_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await run_alembic(db_engine, "upgrade", "head")
        await clear_accounts(db_engine)


@pytest.fixture
async def lite_engine(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield a SQLite file at the revision, with a published task."""
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "own.db"))
    try:
        await run_alembic(engine, "upgrade", REVISION)
        await write_chain(engine, "search-text-resume@example.test", dataset=True)
        yield engine
    finally:
        await engine.dispose()


def _shapes(connection: Connection) -> dict[str, Any]:
    """Return the columns and the constraint and index names of every table."""
    inspector = inspect(connection)
    return {
        name: (
            [(c["name"], str(c["type"]), c["nullable"]) for c in inspector.get_columns(name)],
            {
                item["name"]
                for item in (
                    inspector.get_pk_constraint(name),
                    *inspector.get_foreign_keys(name),
                    *inspector.get_unique_constraints(name),
                    *inspector.get_check_constraints(name),
                    *inspector.get_indexes(name),
                )
            },
        )
        for name in inspector.get_table_names()
    }


def _whole(name: str) -> Select[Any]:
    return select(literal_column("*")).select_from(table(name))


async def _state(engine: AsyncEngine) -> tuple[dict[str, Any], dict[str, set[str]], str]:
    """Return every table's shape and rows, and the revision the database names."""
    async with engine.connect() as conn:
        shapes = await conn.run_sync(_shapes)
        version = (await conn.execute(text("SELECT version_num FROM alembic_version"))).scalar_one()
        rows = {
            # The columns are the database's own: a model may be ahead of the revision.
            name: {str(tuple(row)) for row in await conn.execute(_whole(name))}
            for name in shapes
            if name != "alembic_version"
        }
        return shapes, rows, version


def _row(config_version_id: uuid.UUID, item_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    return {
        "dataset_item_id": item_id,
        "config_version_id": config_version_id,
        "search_text": "made-up text",
        "named_by_id": True,
        "summary_count": None,
        "summary_count_kind": None,
    } | overrides


HISTORY = "annotation_history_event"
OWN_EVENTS = "ix_annotation_history_event_assignment_actor_event_no"
"""The one thing the revision adds to a table that was there."""


async def _write(engine: AsyncEngine, *rows: dict[str, Any]) -> None:
    async with engine.begin() as conn:
        await write_rows(conn, TABLE, rows)


async def _keys(engine: AsyncEngine) -> set[tuple[uuid.UUID, uuid.UUID]]:
    columns = TaskItemSearchText.config_version_id, TaskItemSearchText.dataset_item_id
    async with engine.connect() as conn:
        return {(row[0], row[1]) for row in await conn.execute(select(*columns))}


async def test_the_head_has_an_empty_table_and_nothing_else_changes(
    head_engine: AsyncEngine,
) -> None:
    """Scenario: 升到最新後有一張空的搜尋文字表."""
    await write_chain(head_engine, "search-text-migration@example.test", dataset=True)
    await run_alembic(head_engine, "downgrade", BEFORE)
    shapes, rows, _ = await _state(head_engine)
    assert TABLE not in shapes

    for _ in range(2):
        await run_alembic(head_engine, "upgrade", REVISION)
        after_shapes, after_rows, version = await _state(head_engine)
        columns, names = after_shapes.pop(TABLE)
        assert [name for name, _, _ in columns] == COLUMNS
        assert [name for name, _, nullable in columns if nullable] == COLUMNS[4:]
        assert names == NAMES
        assert after_rows.pop(TABLE) == set()
        after_shapes[HISTORY][1].remove(OWN_EVENTS)
        assert (after_shapes, after_rows, version) == (shapes, rows, REVISION)

        await run_alembic(head_engine, "downgrade", BEFORE)
        assert await _state(head_engine) == (shapes, rows, BEFORE)


async def test_the_text_is_lost_on_the_way_down_and_nothing_else_is(
    head_engine: AsyncEngine,
) -> None:
    chain = await write_chain(head_engine, "search-text-down@example.test", dataset=True)
    await _write(head_engine, _row(chain.scope.config_version_id, chain.dataset_item_id))
    await run_alembic(head_engine, "downgrade", REVISION)
    _, rows, _ = await _state(head_engine)
    assert len(rows.pop(TABLE)) == 1

    await run_alembic(head_engine, "downgrade", BEFORE)
    await run_alembic(head_engine, "upgrade", REVISION)

    _, after, _ = await _state(head_engine)
    assert after.pop(TABLE) == set()
    assert after == rows


async def test_an_interrupted_upgrade_can_be_run_again(lite_engine: AsyncEngine) -> None:
    """Scenario: 升降版中斷後可以重跑: everything is there, the database names the one before."""
    finished = await _state(lite_engine)
    async with lite_engine.begin() as conn:
        await conn.execute(text("UPDATE alembic_version SET version_num = :r"), {"r": BEFORE})

    await run_alembic(lite_engine, "upgrade", REVISION)

    assert await _state(lite_engine) == finished


async def test_an_interrupted_downgrade_can_be_run_again(lite_engine: AsyncEngine) -> None:
    """Scenario: 升降版中斷後可以重跑: the table is gone, the database still names this one."""
    await run_alembic(lite_engine, "downgrade", BEFORE)
    finished = await _state(lite_engine)
    async with lite_engine.begin() as conn:
        await conn.execute(text("UPDATE alembic_version SET version_num = :r"), {"r": REVISION})

    await run_alembic(lite_engine, "downgrade", BEFORE)

    assert await _state(lite_engine) == finished


async def test_the_table_refuses_rows_that_cannot_be(head_engine: AsyncEngine) -> None:
    """Scenario: 搜尋用的字擋下不合法的列."""
    chain = await write_chain(head_engine, "search-text-rows@example.test", dataset=True)
    config, item = chain.scope.config_version_id, chain.dataset_item_id
    refused = [
        (r"(?i)foreign key", _row(uuid.uuid4(), item)),
        (r"(?i)foreign key", _row(config, uuid.uuid4())),
        ("summary_count_pair", _row(config, item, summary_count=5)),
        ("summary_count_pair", _row(config, item, summary_count_kind="items")),
        ("summary_count_pair", _row(config, item, summary_count=5, summary_count_kind="turns")),
        (r"(?i)not[- ]null", _row(config, item, search_text=None)),
    ]

    for reason, row in refused:
        with pytest.raises(IntegrityError, match=reason):
            await _write(head_engine, row)
    assert await _keys(head_engine) == set()

    await _write(head_engine, _row(config, item, summary_count=5, summary_count_kind="fields"))
    with pytest.raises(IntegrityError, match=r"(?i)unique"):
        await _write(head_engine, _row(config, item))
    assert await _keys(head_engine) == {(config, item)}


async def test_the_text_goes_with_its_item_and_with_its_version(head_engine: AsyncEngine) -> None:
    """Scenario: 資料刪除時搜尋用的字一起刪."""
    chain = await write_chain(head_engine, "search-text-gone@example.test", dataset=True)
    config, later, kept = chain.scope.config_version_id, uuid.uuid4(), chain.dataset_item_id
    unused = await write_version(head_engine, chain.scope.user_id)
    async with head_engine.begin() as conn:
        first = (await conn.execute(select(TaskConfigVersion.__table__).filter_by(id=config))).one()
        await write_rows(
            conn, "task_config_version", [{**first._mapping, "id": later, "version_no": 2}]
        )
    await _write(
        head_engine,
        *(_row(config, item) for item in (kept, unused.item_id, unused.bare_item_id)),
        _row(later, kept),
    )

    async with head_engine.begin() as conn:
        await conn.execute(delete(DatasetItemPrivate).filter_by(dataset_item_id=unused.item_id))
        await conn.execute(delete(DatasetItem).filter_by(dataset_import_batch_id=unused.batch_id))
    assert await _keys(head_engine) == {(config, kept), (later, kept)}

    async with head_engine.begin() as conn:
        await conn.execute(delete(TaskConfigVersion).filter_by(id=later))
    assert await _keys(head_engine) == {(config, kept)}
