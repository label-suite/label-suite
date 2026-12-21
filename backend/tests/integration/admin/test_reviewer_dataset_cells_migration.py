"""Integration tests for the data-fix revision that resets the reviewer's dataset cells.

Covers spec ``role-permission-matrix`` "升版時把已存成開的審核員資料集三格改成關" on both
databases. Each test starts at head with the initial matrix, writes the stored values the
way an older release could have left them, steps down to the revision below the data fix
and upgrades to head again, so the data fix runs over those values. The rows are written
with ``sa.table()``. ``role_db`` restores the matrix, the accounts and the audit log
afterwards; the test that rebuilds the schema from the account revision brings the tables
back itself.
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
from tests.integration.conftest import ACCOUNT_REVISION
from tests.support.profile import assert_error
from tests.support.users import admin

pytestmark = pytest.mark.integration

PRIOR_REVISION = "4ae0a68be1b3"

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

REVIEWER_CELLS = (
    ("reviewer", "dataset.stats.view"),
    ("reviewer", "dataset.quality.view"),
    ("reviewer", "dataset.ingestion.view"),
)
LEADER_CELLS = (
    ("project_leader", "dataset.stats.view"),
    ("project_leader", "dataset.quality.view"),
    ("project_leader", "dataset.ingestion.view"),
)


def _set(cell: tuple[str, str], allowed: bool) -> Any:
    return (
        sa.update(PERMISSIONS)
        .where(
            PERMISSIONS.c.role_type == "task",
            PERMISSIONS.c.role_key == cell[0],
            PERMISSIONS.c.permission_key == cell[1],
        )
        .values(allowed=allowed)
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


async def test_the_fix_resets_the_reviewer_dataset_cells_stored_on(
    matrix_db: AsyncEngine, role_db: AsyncSession
) -> None:
    """升版時把審核員存成開的資料集三格改成關."""
    await _write(matrix_db, *(_set(cell, True) for cell in REVIEWER_CELLS))
    before = await stored_rows(role_db)
    audits = await audit_count(role_db)

    await _rerun_fix(matrix_db)

    after = await stored_rows(role_db)
    for cell in REVIEWER_CELLS:
        assert _task_row(cell, False) in after
    changed = {_task_row(cell, True) for cell in REVIEWER_CELLS}
    unchanged = [row for row in before if row not in changed]
    assert len(after) == len(before) == 62
    assert len(unchanged) == 59
    assert all(row in after for row in unchanged)
    assert await stored_version(role_db) == 4
    assert await audit_count(role_db) == audits


async def test_the_fix_leaves_the_version_alone_when_the_three_cells_are_off(
    matrix_db: AsyncEngine, role_db: AsyncSession
) -> None:
    """審核員的三格都是關時升版不動版本."""
    await _write(matrix_db, *(_set(cell, False) for cell in REVIEWER_CELLS))
    rows = await stored_rows(role_db)
    stamps = await _timestamps(matrix_db)

    await _rerun_fix(matrix_db)

    assert await stored_rows(role_db) == rows
    assert await _timestamps(matrix_db) == stamps
    assert await stored_version(role_db) == 3


async def test_the_fix_leaves_the_project_leader_dataset_cells_alone(
    matrix_db: AsyncEngine, role_db: AsyncSession
) -> None:
    """專案負責人的資料集三格不受升版修正影響."""
    await _write(
        matrix_db,
        *(_set(cell, True) for cell in LEADER_CELLS),
        *(_set(cell, True) for cell in REVIEWER_CELLS),
    )

    await _rerun_fix(matrix_db)

    after = await stored_rows(role_db)
    for cell in LEADER_CELLS:
        assert _task_row(cell, True) in after
    for cell in REVIEWER_CELLS:
        assert _task_row(cell, False) in after


async def test_the_fix_leaves_other_damage_for_the_read_to_refuse(
    matrix_db: AsyncEngine, role_db: AsyncSession, role_client: httpx.AsyncClient
) -> None:
    """其他種類的損壞不由這次修正處理."""
    unknown = sa.insert(PERMISSIONS).values(
        role_type="task",
        role_key="reviewer",
        permission_key="legacy.removed.view",
        allowed=True,
        updated_at=datetime.now(UTC),
    )
    await _write(matrix_db, unknown, _set(REVIEWER_CELLS[0], True))

    await _rerun_fix(matrix_db)

    after = await stored_rows(role_db)
    assert _task_row(REVIEWER_CELLS[0], False) in after
    assert ("task", "reviewer", "legacy.removed.view", True) in after
    browser, _ = await admin(role_client, role_db)
    response = await browser.request("GET", MATRIX_PATH)
    assert_error(response, 409, "ADMIN_ROLE_MATRIX_STORED_INVALID")


async def test_a_downgrade_keeps_the_values_the_fix_changed(
    matrix_db: AsyncEngine, role_db: AsyncSession
) -> None:
    """降版不還原審核員資料集三格."""
    await _write(matrix_db, *(_set(cell, True) for cell in REVIEWER_CELLS))
    await _rerun_fix(matrix_db)
    assert await stored_version(role_db) == 4

    await run_alembic(matrix_db, "downgrade", PRIOR_REVISION)
    try:
        async with matrix_db.connect() as conn:
            current = await conn.execute(sa.select(ALEMBIC_VERSION.c.version_num))
            assert list(current.scalars()) == [PRIOR_REVISION]
        after = await stored_rows(role_db)
        for cell in REVIEWER_CELLS:
            assert _task_row(cell, False) in after
        assert await stored_version(role_db) == 4
    finally:
        await run_alembic(matrix_db, "upgrade", "head")


async def test_a_fresh_database_upgraded_to_head_has_the_reviewer_cells_off(
    matrix_db: AsyncEngine, role_db: AsyncSession
) -> None:
    """全新資料庫升到最新時審核員的資料集三格為關."""
    await run_alembic(matrix_db, "downgrade", ACCOUNT_REVISION)
    try:
        await run_alembic(matrix_db, "upgrade", "head")
        after = await stored_rows(role_db)
        for cell in REVIEWER_CELLS:
            assert _task_row(cell, False) in after
        for cell in LEADER_CELLS:
            assert _task_row(cell, True) in after
        async with matrix_db.connect() as conn:
            versions = list((await conn.execute(sa.select(VERSION.c.version))).scalars())
        assert versions == [2]
    finally:
        # matrix_db rewrites rows only, so this test brings the tables back itself.
        await run_alembic(matrix_db, "upgrade", "head")
