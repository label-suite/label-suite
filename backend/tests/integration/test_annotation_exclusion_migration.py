"""Integration tests for the annotation exclusion revision ``a7d3e5f1b208`` (task-lifecycle L4).

Covers the two scenarios of the spec ``database-migration`` requirement "標記排除紀錄表在兩種
資料庫上可升可降": the head has the empty table, and the table can be stepped down and up
again. PostgreSQL runs share one database, so every test starts with ``downgrade base`` and
ends with the rows deleted and ``upgrade head``.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, func, insert, inspect, select
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.task.models import TaskAnnotationAssignment, TaskAnnotationExclusion
from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import WHEN, write_chain
from tests.integration.conftest import clear_accounts

pytestmark = pytest.mark.integration

DATASET_REVISION = "a7c3e5190b42"
EXCLUSION_REVISION = "a7d3e5f1b208"
TABLE = "task_annotation_exclusion"
COLUMNS = ["id", "assignment_id", "excluded_by_user_id", "excluded_at", "reason"]


def test_the_revision_sits_on_the_dataset_revision() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(EXCLUSION_REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == DATASET_REVISION


@pytest.fixture
async def exclusion_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def _shapes(connection: Connection) -> dict[str, Any]:
    """Return the columns and the constraint and index names of every table."""
    inspector = inspect(connection)
    shapes: dict[str, Any] = {}
    for table in inspector.get_table_names():
        items: list[Any] = [
            inspector.get_pk_constraint(table),
            *inspector.get_foreign_keys(table),
            *inspector.get_unique_constraints(table),
            *inspector.get_check_constraints(table),
            *inspector.get_indexes(table),
        ]
        shapes[table] = (
            [(c["name"], str(c["type"]), c["nullable"]) for c in inspector.get_columns(table)],
            {item["name"] for item in items},
        )
    return shapes


async def _count(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        return (
            await conn.execute(select(func.count()).select_from(TaskAnnotationExclusion))
        ).scalar_one()


async def test_head_adds_the_empty_table_with_five_required_columns(
    exclusion_engine: AsyncEngine,
) -> None:
    """升到最新後有排除紀錄表且沒有資料."""
    await run_alembic(exclusion_engine, "downgrade", DATASET_REVISION)
    async with exclusion_engine.connect() as conn:
        before = await conn.run_sync(_shapes)
    await run_alembic(exclusion_engine, "upgrade", EXCLUSION_REVISION)
    async with exclusion_engine.connect() as conn:
        after = await conn.run_sync(_shapes)

    assert TABLE not in before
    columns, _ = after.pop(TABLE)
    assert [name for name, _, _ in columns] == COLUMNS
    assert [name for name, _, nullable in columns if nullable] == []
    assert await _count(exclusion_engine) == 0
    assert after == before


async def test_stepping_down_with_an_exclusion_drops_only_the_table_and_up_restores_it_empty(
    exclusion_engine: AsyncEngine,
) -> None:
    """排除紀錄表可以還原再升級: the downgrade loses the exclusions, nothing else."""
    chain = await write_chain(exclusion_engine, "exclusion-migration@example.test", dataset=True)
    async with exclusion_engine.begin() as conn:
        await conn.execute(
            insert(TaskAnnotationExclusion),
            [
                {
                    "id": uuid.uuid4(),
                    "assignment_id": chain.assignment_id,
                    "excluded_by_user_id": chain.scope.user_id,
                    "excluded_at": WHEN,
                    "reason": "the annotator left the project",
                }
            ],
        )
    await run_alembic(exclusion_engine, "downgrade", EXCLUSION_REVISION)
    async with exclusion_engine.connect() as conn:
        before = await conn.run_sync(_shapes)

    await run_alembic(exclusion_engine, "downgrade", DATASET_REVISION)
    async with exclusion_engine.connect() as conn:
        downgraded = await conn.run_sync(_shapes)
        slots = (
            await conn.execute(select(func.count()).select_from(TaskAnnotationAssignment))
        ).scalar_one()
    await run_alembic(exclusion_engine, "upgrade", EXCLUSION_REVISION)
    async with exclusion_engine.connect() as conn:
        again = await conn.run_sync(_shapes)

    assert downgraded == {t: shape for t, shape in before.items() if t != TABLE}
    assert slots == 1
    assert again == before
    assert await _count(exclusion_engine) == 0
