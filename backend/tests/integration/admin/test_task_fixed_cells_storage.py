"""Integration tests that the database does not guard the task-layer fixed cells.

Covers spec ``role-permission-matrix`` "任務層的固定格由儲存規則擋，資料庫層不擋". The 23
task-layer cells outside the PRD ceiling are fixed off, but no CHECK enforces it: the save
rules refuse them, the read refuses a matrix that stores one on, and authorization
intersects every cell with the ceiling (role-ceiling-fixed-cells design D2, system-design
T1). These tests pin that decision. If someone adds a CHECK for these cells, they fail,
and the design (and the tests that write such a stored matrix on purpose) must change
first. Every test uses ``matrix_db``, which restores the initial matrix before and after.
"""

from datetime import UTC, datetime

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.permissions import PERMISSION_REGISTRY
from app.modules.admin.models import AdminRolePermission

pytestmark = pytest.mark.integration

TASK_CELLS_OUTSIDE_CEILING = sorted(
    (role, key.value)
    for key, spec in PERMISSION_REGISTRY.items()
    if spec.layer == "task"
    for role, inside in spec.ceiling.items()
    if not inside
)
"""The 23 task-layer cells outside the PRD ceiling, from the registry."""


def test_there_are_23_task_cells_outside_the_ceiling() -> None:
    assert len(TASK_CELLS_OUTSIDE_CEILING) == 23


@pytest.mark.parametrize(
    ("role", "key"),
    TASK_CELLS_OUTSIDE_CEILING,
    ids=[f"{role}-{key}" for role, key in TASK_CELLS_OUTSIDE_CEILING],
)
async def test_a_task_fixed_cell_can_be_stored_on_without_an_integrity_error(
    matrix_db: AsyncEngine, role: str, key: str
) -> None:
    m = AdminRolePermission
    where = (m.role_type == "task", m.role_key == role, m.permission_key == key)
    async with matrix_db.begin() as conn:
        result = await conn.execute(
            update(m).where(*where).values(allowed=True, updated_at=datetime.now(UTC))
        )
        assert result.rowcount == 1

    async with matrix_db.connect() as conn:
        stored = (await conn.execute(select(m.allowed).where(*where))).scalar_one()
    assert stored is True
