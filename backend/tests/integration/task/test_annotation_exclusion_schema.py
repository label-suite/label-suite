"""Integration tests for ``task_annotation_exclusion`` at head (task-lifecycle L4).

Covers the spec ``database-migration`` scenario "排除紀錄表擋下不合法的值" and the constraint
names, which both tiers carry. Rows are written with Core ``insert`` so nothing in the
application stands between the write and the constraint. A rejected CHECK is matched by its
name, which both tiers put in the message; a rejected unique key only as ``IntegrityError``,
because SQLite names the columns, not the constraint. Every test runs on ``work_engine``.
"""

import uuid
from typing import Any

import pytest
from sqlalchemy import Connection, delete, func, insert, inspect, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.task.models import TaskAnnotationAssignment, TaskAnnotationExclusion
from tests.integration.annotation_work_rows import WHEN, WorkChain, write_chain

pytestmark = pytest.mark.integration

CONSTRAINT_NAMES = {
    "pk_task_annotation_exclusion",
    "uq_task_annotation_exclusion_assignment_id",
    "fk_task_annotation_exclusion_assignment",
    "fk_task_annotation_exclusion_excluded_by_user_id_users",
    "ck_task_annotation_exclusion_reason_not_empty",
}


def exclusion_row(chain: WorkChain, **overrides: Any) -> dict[str, Any]:
    """Return a complete, valid exclusion of the chain's slot."""
    return {
        "id": uuid.uuid4(),
        "assignment_id": chain.assignment_id,
        "excluded_by_user_id": chain.scope.user_id,
        "excluded_at": WHEN,
        "reason": "the annotator left the project",
    } | overrides


async def _write(engine: AsyncEngine, row: dict[str, Any]) -> None:
    async with engine.begin() as conn:
        await conn.execute(insert(TaskAnnotationExclusion), [row])


async def _count(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        return (
            await conn.execute(select(func.count()).select_from(TaskAnnotationExclusion))
        ).scalar_one()


def _names(connection: Connection) -> set[str | None]:
    inspector = inspect(connection)
    table = "task_annotation_exclusion"
    items: list[Any] = [
        inspector.get_pk_constraint(table),
        *inspector.get_foreign_keys(table),
        *inspector.get_unique_constraints(table),
        *inspector.get_check_constraints(table),
        *inspector.get_indexes(table),
    ]
    return {item["name"] for item in items}


async def test_the_table_carries_the_same_constraint_names_on_both_tiers(
    work_engine: AsyncEngine,
) -> None:
    """排除紀錄表的約束名稱在兩種資料庫相同."""
    async with work_engine.connect() as conn:
        names = await conn.run_sync(_names)

    assert names == CONSTRAINT_NAMES


async def test_the_table_rejects_invalid_values(work_engine: AsyncEngine) -> None:
    """排除紀錄表擋下不合法的值: each direct write is rejected by its own constraint."""
    chain = await write_chain(work_engine, "exclusion-rejects@example.test", dataset=True)

    with pytest.raises(IntegrityError, match="reason_not_empty"):
        await _write(work_engine, exclusion_row(chain, reason=""))
    with pytest.raises(IntegrityError, match=r"(?i)not[- ]null"):
        await _write(work_engine, exclusion_row(chain, reason=None))
    with pytest.raises(IntegrityError, match=r"(?i)foreign key"):
        await _write(work_engine, exclusion_row(chain, assignment_id=uuid.uuid4()))
    with pytest.raises(IntegrityError, match=r"(?i)foreign key"):
        await _write(work_engine, exclusion_row(chain, excluded_by_user_id=uuid.uuid4()))

    assert await _count(work_engine) == 0

    # The same slot accepts a valid row, so the rejections came from the overridden values,
    # and a second exclusion of that slot is refused.
    await _write(work_engine, exclusion_row(chain))
    with pytest.raises(IntegrityError, match=r"(?i)unique"):
        await _write(work_engine, exclusion_row(chain))
    assert await _count(work_engine) == 1


async def test_a_slot_with_an_exclusion_cannot_be_deleted(work_engine: AsyncEngine) -> None:
    """The foreign key to the slot restricts deleting it, so the evidence cannot be orphaned."""
    chain = await write_chain(work_engine, "exclusion-restrict@example.test", dataset=True)
    await _write(work_engine, exclusion_row(chain))

    with pytest.raises(IntegrityError, match=r"(?i)foreign key"):
        async with work_engine.begin() as conn:
            await conn.execute(
                delete(TaskAnnotationAssignment).where(
                    TaskAnnotationAssignment.id == chain.assignment_id
                )
            )

    assert await _count(work_engine) == 1
