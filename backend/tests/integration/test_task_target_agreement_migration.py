"""Integration tests for the target-agreement revision ``8d09a515c4bb`` (iaa-metric-registry D3).

The revision adds ``task.target_agreement_overrides`` and nothing else: ``ADD COLUMN`` up,
``DROP COLUMN`` down, no rebuild of ``task``. These tests check the revision chain, that
existing tasks read ``{}`` after the upgrade, that a stepped-down task keeps every other
column, that the numbers 0, 1, 0.755 and 1e-7 come back equal, and that NULL is refused, on
SQLite and PostgreSQL. A task written at head and then stepped down stands for a task that
existed before the revision: the downgrade drops only the column, so the row is the same.

Rows are written with Core ``update`` so nothing in the application stands between the write
and the constraint. PostgreSQL runs share one database, so every test starts with
``downgrade base`` and ends with the rows deleted and ``upgrade head``.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, inspect, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.task.models import Task
from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import write_scope
from tests.integration.conftest import clear_accounts

pytestmark = pytest.mark.integration

TRIAL_IAA_REVISION = "45b142204bb3"
TARGET_AGREEMENT_REVISION = "8d09a515c4bb"
CURRENT_CYCLE_REVISION = "e2c94b7d10a6"
EXCLUSION_REVISION = "a7d3e5f1b208"
COLUMN = "target_agreement_overrides"
OTHER_COLUMNS = [c for c in Task.__table__.columns if c.name != COLUMN]


def test_the_revision_sits_on_the_trial_iaa_revision_under_the_only_head() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(TARGET_AGREEMENT_REVISION)

    assert script.get_heads() == [EXCLUSION_REVISION]
    assert revision is not None
    assert revision.down_revision == TRIAL_IAA_REVISION


@pytest.fixture
async def target_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


async def _write_overrides(engine: AsyncEngine, task_id: uuid.UUID, value: Any) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            update(Task).where(Task.id == task_id).values({COLUMN: value}),
        )


async def _read_overrides(engine: AsyncEngine, task_id: uuid.UUID) -> Any:
    async with engine.connect() as conn:
        return (
            await conn.execute(select(Task.__table__.c[COLUMN]).where(Task.id == task_id))
        ).scalar_one()


async def _read_other_columns(engine: AsyncEngine, task_id: uuid.UUID) -> tuple[Any, ...]:
    async with engine.connect() as conn:
        row = (await conn.execute(select(*OTHER_COLUMNS).where(Task.id == task_id))).one()
    return tuple(row)


def _task_columns(connection: Connection) -> dict[str, tuple[str, bool]]:
    return {
        c["name"]: (str(c["type"]), c["nullable"]) for c in inspect(connection).get_columns("task")
    }


async def test_the_column_is_required_and_the_revision_changes_no_other_column(
    target_engine: AsyncEngine,
) -> None:
    """升到最新後多一欄且其他欄位不變."""
    await run_alembic(target_engine, "downgrade", TRIAL_IAA_REVISION)
    async with target_engine.connect() as conn:
        before = await conn.run_sync(_task_columns)
    await run_alembic(target_engine, "upgrade", TARGET_AGREEMENT_REVISION)
    async with target_engine.connect() as conn:
        after = await conn.run_sync(_task_columns)

    assert COLUMN not in before
    assert after.pop(COLUMN)[1] is False
    assert after == before


async def test_existing_tasks_read_an_empty_object_after_the_upgrade(
    target_engine: AsyncEngine,
) -> None:
    """既有任務升級後讀到空物件, 其他欄位不變."""
    scope = await write_scope(target_engine, "target-agreement-existing@example.test")
    others = await _read_other_columns(target_engine, scope.task_id)

    await run_alembic(target_engine, "downgrade", TRIAL_IAA_REVISION)
    await run_alembic(target_engine, "upgrade", "head")

    assert await _read_overrides(target_engine, scope.task_id) == {}
    assert await _read_other_columns(target_engine, scope.task_id) == others


async def test_stepping_down_loses_the_thresholds_and_up_gives_an_empty_object(
    target_engine: AsyncEngine,
) -> None:
    """降一版再升後門檻清空, 其他欄位不變."""
    scope = await write_scope(target_engine, "target-agreement-down@example.test")
    await _write_overrides(target_engine, scope.task_id, {"entity_recognition": 0.755})
    others = await _read_other_columns(target_engine, scope.task_id)
    assert await _read_overrides(target_engine, scope.task_id) == {"entity_recognition": 0.755}

    await run_alembic(target_engine, "downgrade", TRIAL_IAA_REVISION)
    async with target_engine.connect() as conn:
        downgraded = await conn.run_sync(_task_columns)
    await run_alembic(target_engine, "upgrade", "head")

    assert COLUMN not in downgraded
    assert await _read_overrides(target_engine, scope.task_id) == {}
    assert await _read_other_columns(target_engine, scope.task_id) == others


@pytest.mark.parametrize("number", [0, 1, 0.755, 1e-7])
async def test_a_stored_number_reads_back_equal(target_engine: AsyncEngine, number: float) -> None:
    """0, 1, 0.755 與 1e-7 存讀相等."""
    scope = await write_scope(target_engine, "target-agreement-number@example.test")
    await _write_overrides(target_engine, scope.task_id, {"entity_recognition": number})

    read = await _read_overrides(target_engine, scope.task_id)

    assert read == {"entity_recognition": number}
    assert read["entity_recognition"] == number


async def test_the_column_refuses_null(target_engine: AsyncEngine) -> None:
    """欄位不接受 NULL."""
    scope = await write_scope(target_engine, "target-agreement-null@example.test")

    with pytest.raises(IntegrityError, match=r"(?i)not[- ]null") as refused:
        await _write_overrides(target_engine, scope.task_id, None)

    assert COLUMN in str(refused.value.orig)
    assert await _read_overrides(target_engine, scope.task_id) == {}
