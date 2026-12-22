"""Integration tests for the dataset revision ``a7c3e5190b42`` (dataset-import task 3.2).

Covers the spec ``database-migration`` scenarios "沒有資料集時可以還原與再升級" and "有資料集時停止
降級" on SQLite and PostgreSQL: with tasks that have no dataset the revision goes down and up
again and leaves every other table, trigger and row as it was; with a dataset the downgrade
stops before it changes anything. The shape of the tables is in
``dataset/test_dataset_schema.py`` and the behaviour of the triggers in
``dataset/test_sealed_immutable.py``.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic import command
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, inspect, select, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.task.models import Task, TaskMembership
from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import write_chain
from tests.integration.conftest import clear_accounts
from tests.integration.dataset_rows import read_rows, write_user, write_version

pytestmark = pytest.mark.integration

CURRENT_CYCLE_REVISION = "e2c94b7d10a6"
DATASET_REVISION = "a7c3e5190b42"
COLUMN = "dataset_version_id"
PROTECTED = ("dataset_version", "dataset_import_batch", "dataset_item", "dataset_item_private")
TABLES = {"dataset", *PROTECTED}
POSTGRES_TRIGGERS = {
    f"{t}_{kind}" for t in PROTECTED for kind in ("protect_sealed", "reject_truncate")
}
POSTGRES_FUNCTIONS = {*(f"{t}_protect_sealed" for t in PROTECTED), "dataset_reject_truncate"}
SQLITE_TRIGGERS = {
    f"{t}_protect_sealed_{event}" for t in PROTECTED for event in ("insert", "update", "delete")
}


def test_the_revision_is_the_only_head_on_top_of_the_current_cycle_revision() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(DATASET_REVISION)

    assert script.get_heads() == [DATASET_REVISION]
    assert revision is not None
    assert revision.down_revision == CURRENT_CYCLE_REVISION


@pytest.fixture
async def dataset_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def _programs(connection: Connection) -> set[str]:
    """Return the names of every trigger, and of every trigger function on PostgreSQL."""
    if connection.dialect.name == "sqlite":
        query = "SELECT name FROM sqlite_master WHERE type = 'trigger'"
    else:
        query = (
            "SELECT tgname FROM pg_trigger WHERE NOT tgisinternal"
            " UNION SELECT proname FROM pg_proc WHERE prorettype = 'trigger'::regtype"
            " AND pronamespace = 'public'::regnamespace"
        )
    return set(connection.execute(text(query)).scalars())


def _shapes(connection: Connection) -> dict[str, Any]:
    """Return the columns, constraints and indexes of every table."""
    inspector = inspect(connection)
    return {
        name: sorted(
            str(part)
            for part in (
                *((c["name"], str(c["type"]), c["nullable"]) for c in inspector.get_columns(name)),
                inspector.get_pk_constraint(name),
                *inspector.get_foreign_keys(name),
                *inspector.get_unique_constraints(name),
                *inspector.get_check_constraints(name),
                *((i["name"], i["column_names"], i["unique"]) for i in inspector.get_indexes(name)),
            )
        )
        for name in inspector.get_table_names()
    }


async def _state(engine: AsyncEngine) -> tuple[dict[str, Any], set[str]]:
    async with engine.connect() as conn:
        return await conn.run_sync(_shapes), await conn.run_sync(_programs)


async def _task_rows(engine: AsyncEngine) -> list[Any]:
    """Return every task and membership without the column of this revision."""
    kept = [column for column in Task.__table__.columns if column.name != COLUMN]
    async with engine.connect() as conn:
        tasks = (await conn.execute(select(*kept))).all()
        return [*tasks, *(await conn.execute(select(TaskMembership.__table__))).all()]


async def test_the_revision_goes_down_and_up_again_without_datasets(
    dataset_engine: AsyncEngine,
) -> None:
    """沒有資料集時可以還原與再升級."""
    await write_chain(dataset_engine, "dataset-down@example.test")
    upgraded = await _state(dataset_engine)
    rows = await _task_rows(dataset_engine)

    await run_alembic(dataset_engine, "downgrade", CURRENT_CYCLE_REVISION)
    shapes, programs = await _state(dataset_engine)
    rows_down = await _task_rows(dataset_engine)
    await run_alembic(dataset_engine, "upgrade", "head")

    on_sqlite = dataset_engine.dialect.name == "sqlite"
    ours = SQLITE_TRIGGERS if on_sqlite else POSTGRES_TRIGGERS | POSTGRES_FUNCTIONS
    assert upgraded[1] - programs == ours
    assert programs < upgraded[1]
    assert upgraded[0].keys() - shapes.keys() == TABLES
    assert not any(COLUMN in part for part in shapes["task"])
    assert set(shapes["task"]) < set(upgraded[0]["task"])
    assert {t: s for t, s in shapes.items() if t != "task"} == {
        t: s for t, s in upgraded[0].items() if t not in TABLES | {"task"}
    }
    assert rows_down == rows
    assert await _state(dataset_engine) == upgraded
    assert await _task_rows(dataset_engine) == rows
    async with dataset_engine.connect() as conn:
        assert (await conn.execute(select(Task.dataset_version_id))).scalars().all() == [None]


async def test_both_directions_run_in_one_transaction_with_tasks(
    dataset_engine: AsyncEngine,
) -> None:
    """``alembic upgrade`` runs every revision in one transaction, from any older one."""
    await write_chain(dataset_engine, "dataset-one-transaction@example.test")
    upgraded = await _state(dataset_engine)

    def down_up(connection: Connection) -> None:
        config = alembic_config(connection)
        command.downgrade(config, "8d09a515c4bb")
        command.upgrade(config, "head")

    async with dataset_engine.begin() as conn:
        await conn.run_sync(down_up)

    assert await _state(dataset_engine) == upgraded


async def test_the_downgrade_stops_when_there_is_a_dataset(dataset_engine: AsyncEngine) -> None:
    """有資料集時停止降級."""
    user_id: uuid.UUID = await write_user(dataset_engine, "dataset-kept@example.test")
    await write_version(dataset_engine, user_id, sealed=True)
    before = await _state(dataset_engine)
    rows = await read_rows(dataset_engine)

    with pytest.raises(
        RuntimeError, match=r"there are 1 dataset\(s\).*sealed versions must be kept"
    ):
        await run_alembic(dataset_engine, "downgrade", CURRENT_CYCLE_REVISION)

    assert await _state(dataset_engine) == before
    assert await read_rows(dataset_engine) == rows
    async with dataset_engine.connect() as conn:
        version = await conn.scalar(text("SELECT version_num FROM alembic_version"))
    assert version == DATASET_REVISION
