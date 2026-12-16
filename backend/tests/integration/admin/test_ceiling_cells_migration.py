"""Integration tests for the data-fix revision that resets cells outside the ceiling.

Covers spec ``role-permission-matrix`` "升版時把已存成開的上限外任務層格改成關" on both
databases. Each test starts at head with the initial matrix, writes the stored values the
way an older release (or a direct database edit) could have left them, steps down to the
revision below the data fix and upgrades to head again, so the data fix runs over those
values. No task row exists, so the later task-creation revision steps down too. The rows
are written with ``sa.table()`` and no CHECK is bypassed: the fixed-cell CHECK covers only
the platform layer (role-ceiling-fixed-cells design D2). ``role_db`` restores the matrix, the
accounts and the audit log afterwards.
"""

from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.conftest import run_alembic
from tests.integration.admin.conftest import (
    MATRIX_PATH,
    audit_count,
    stored_rows,
    stored_version,
)
from tests.support.profile import assert_error
from tests.support.users import admin

pytestmark = pytest.mark.integration

PRIOR_REVISION = "c5917723a094"

PERMISSIONS = sa.table(
    "admin_role_permission",
    sa.column("role_type", sa.String),
    sa.column("role_key", sa.String),
    sa.column("permission_key", sa.String),
    sa.column("allowed", sa.Boolean),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)
VERSION = sa.table(
    "admin_role_permission_version",
    sa.column("id", sa.SmallInteger),
    sa.column("version", sa.Integer),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)
ALEMBIC_VERSION = sa.table("alembic_version", sa.column("version_num", sa.String))

ANNOTATOR_DETAIL = ("annotator", "task.detail.view")
REVIEWER_EXPORT = ("reviewer", "dataset.export")
LEADER_REVIEW = ("project_leader", "annotation.review")


def _turn_on(role: str, key: str) -> Any:
    return (
        sa.update(PERMISSIONS)
        .where(
            PERMISSIONS.c.role_type == "task",
            PERMISSIONS.c.role_key == role,
            PERMISSIONS.c.permission_key == key,
        )
        .values(allowed=True)
    )


async def _write(engine: AsyncEngine, *statements: Any, version: int = 3) -> None:
    async with engine.begin() as conn:
        for statement in statements:
            await conn.execute(statement)
        await conn.execute(sa.update(VERSION).where(VERSION.c.id == 1).values(version=version))


async def _rerun_fix(engine: AsyncEngine) -> None:
    await run_alembic(engine, "downgrade", PRIOR_REVISION)
    await run_alembic(engine, "upgrade", "head")


async def _timestamps(engine: AsyncEngine) -> dict[tuple[str, str, str], datetime]:
    async with engine.connect() as conn:
        result = await conn.execute(
            sa.select(
                PERMISSIONS.c.role_type,
                PERMISSIONS.c.role_key,
                PERMISSIONS.c.permission_key,
                PERMISSIONS.c.updated_at,
            )
        )
        cells = {(t, r, k): at for t, r, k, at in result}
        version_at = (await conn.execute(sa.select(VERSION.c.updated_at))).scalar_one()
    return {**cells, ("version", "", ""): version_at}


def _task_row(cell: tuple[str, str], allowed: bool) -> tuple[str, str, str, bool]:
    return ("task", cell[0], cell[1], allowed)


async def test_the_fix_resets_the_cells_outside_the_ceiling_stored_on(
    matrix_db: AsyncEngine, role_db: AsyncSession
) -> None:
    """升版時把存成開的上限外格改成關 (the stored-value and audit half)."""
    await _write(matrix_db, _turn_on(*ANNOTATOR_DETAIL), _turn_on(*REVIEWER_EXPORT))
    before = await stored_rows(role_db)
    audits = await audit_count(role_db)

    await _rerun_fix(matrix_db)

    after = await stored_rows(role_db)
    assert _task_row(ANNOTATOR_DETAIL, False) in after
    assert _task_row(REVIEWER_EXPORT, False) in after
    changed = {_task_row(ANNOTATOR_DETAIL, True), _task_row(REVIEWER_EXPORT, True)}
    unchanged = [row for row in before if row not in changed]
    assert len(after) == len(before) == 62
    assert len(unchanged) == 60
    assert all(row in after for row in unchanged)
    assert await stored_version(role_db) == 4
    assert await audit_count(role_db) == audits


async def test_the_fix_leaves_the_version_alone_when_every_outside_cell_is_off(
    matrix_db: AsyncEngine, role_db: AsyncSession
) -> None:
    """上限外的格都是關時升版不動版本."""
    await _write(matrix_db)
    rows = await stored_rows(role_db)
    stamps = await _timestamps(matrix_db)

    await _rerun_fix(matrix_db)

    assert await stored_rows(role_db) == rows
    assert await _timestamps(matrix_db) == stamps
    assert await stored_version(role_db) == 3


async def test_the_fix_leaves_cells_inside_the_ceiling_alone(
    matrix_db: AsyncEngine, role_db: AsyncSession
) -> None:
    """上限內的格不受升版修正影響."""
    await _write(matrix_db, _turn_on(*LEADER_REVIEW), _turn_on(*ANNOTATOR_DETAIL))

    await _rerun_fix(matrix_db)

    after = await stored_rows(role_db)
    assert _task_row(LEADER_REVIEW, True) in after
    assert _task_row(ANNOTATOR_DETAIL, False) in after


async def test_the_fix_leaves_other_damage_for_the_read_to_refuse(
    matrix_db: AsyncEngine, role_db: AsyncSession, role_client: httpx.AsyncClient
) -> None:
    """其他種類的損壞不由升版修正處理."""
    unknown = sa.insert(PERMISSIONS).values(
        role_type="task",
        role_key="annotator",
        permission_key="legacy.removed.view",
        allowed=True,
        updated_at=datetime.now(UTC),
    )
    await _write(matrix_db, unknown, _turn_on(*ANNOTATOR_DETAIL))

    await _rerun_fix(matrix_db)

    after = await stored_rows(role_db)
    assert _task_row(ANNOTATOR_DETAIL, False) in after
    assert ("task", "annotator", "legacy.removed.view", True) in after
    browser, _ = await admin(role_client, role_db)
    response = await browser.request("GET", MATRIX_PATH)
    assert_error(response, 409, "ADMIN_ROLE_MATRIX_STORED_INVALID")


async def test_a_downgrade_keeps_the_values_the_fix_changed(
    matrix_db: AsyncEngine, role_db: AsyncSession
) -> None:
    """降版不還原升版修正改掉的值."""
    await _write(matrix_db, _turn_on(*ANNOTATOR_DETAIL))
    await _rerun_fix(matrix_db)
    assert await stored_version(role_db) == 4

    await run_alembic(matrix_db, "downgrade", PRIOR_REVISION)
    try:
        async with matrix_db.connect() as conn:
            current = await conn.execute(sa.select(ALEMBIC_VERSION.c.version_num))
            assert list(current.scalars()) == [PRIOR_REVISION]
        assert _task_row(ANNOTATOR_DETAIL, False) in await stored_rows(role_db)
        assert await stored_version(role_db) == 4
    finally:
        await run_alembic(matrix_db, "upgrade", "head")


async def test_after_the_fix_the_reset_cells_read_back_fixed_off(
    matrix_db: AsyncEngine, role_db: AsyncSession, role_client: httpx.AsyncClient
) -> None:
    """升版時把存成開的上限外格改成關 (the read half)."""
    await _write(matrix_db, _turn_on(*ANNOTATOR_DETAIL), _turn_on(*REVIEWER_EXPORT))
    await _rerun_fix(matrix_db)
    browser, _ = await admin(role_client, role_db)

    response = await browser.request("GET", MATRIX_PATH)

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["version"] == 4
    cells = {(c["roleKey"], c["permissionKey"]): c for c in data["cells"]}
    for role, key in (ANNOTATOR_DETAIL, REVIEWER_EXPORT):
        assert (cells[(role, key)]["allowed"], cells[(role, key)]["fixed"]) == (False, True)
