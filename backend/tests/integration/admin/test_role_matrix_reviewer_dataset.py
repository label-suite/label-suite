"""Integration tests for the reviewer's three dataset cells in role settings (API half).

Real routes, real authentication and the real permission matrix on the test database. The
reviewer's ``dataset.stats.view``, ``dataset.quality.view`` and ``dataset.ingestion.view``
cells are outside the PRD ceiling, so they are fixed off: ``GET /api/v1/role-matrix`` marks
them ``fixed: true`` and off, ``PUT`` refuses one sent on as ``fixed_cell`` before the
database is touched, and a stored matrix holding one on is refused as a whole. The project
leader's cells on the same keys stay inside the ceiling. Covers spec ``role-settings``
"審核員的資料集三格固定關閉" (the API half; the screen half is the frontend's), "審核員的資料
集格送成開被拒絕", "存檔裡審核員的資料集格被打開也整份拒絕載入" and "升級後審核員的資料集三格
不會讓矩陣載入失敗". A damaged matrix is written with ``unchecked``, which also restores it.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.admin.models import AdminRolePermission
from tests.conftest import run_alembic
from tests.integration.admin.conftest import (
    INITIAL_ROWS,
    MATRIX_PATH,
    UncheckedWriter,
    audit_count,
    initial_cells,
    stored_rows,
    stored_version,
    with_cell,
)
from tests.support.profile import assert_error
from tests.support.users import admin

pytestmark = pytest.mark.integration

DATASET_KEYS = ("dataset.stats.view", "dataset.quality.view", "dataset.ingestion.view")
PRIOR_REVISION = "4ae0a68be1b3"
"""The revision directly below the reviewer dataset-cell data fix."""

TASK_ROLES = ("project_leader", "reviewer", "annotator")
DEFAULT_TASK_MATRIX: dict[str, tuple[bool, bool, bool]] = {
    "task.detail.view": (True, True, False),
    "task.detail.edit": (True, False, False),
    "task.members.manage": (True, False, False),
    "task.lifecycle.manage": (True, False, False),
    "task.delete": (True, False, False),
    "annotation.annotate": (False, False, True),
    "annotation.review": (False, True, False),
    "annotation.exception.resolve": (True, False, False),
    "annotation.dispute.adjudicate": (True, False, False),
    "dataset.stats.view": (True, False, False),
    "dataset.quality.view": (True, False, False),
    "dataset.export": (True, False, False),
    "dataset.ingestion.view": (True, False, False),
    "dataset.ingestion.create": (True, False, False),
}
"""Task-layer key -> (project leader, reviewer, annotator), spec 06-02 §預設矩陣 第 2 條."""


def _cells(data: dict[str, Any]) -> dict[tuple[str, str], dict[str, bool]]:
    return {
        (c["roleKey"], c["permissionKey"]): {"allowed": c["allowed"], "fixed": c["fixed"]}
        for c in data["cells"]
    }


def _turn_on(role: str, key: str) -> Any:
    return (
        update(AdminRolePermission)
        .where(
            AdminRolePermission.role_type == "task",
            AdminRolePermission.role_key == role,
            AdminRolePermission.permission_key == key,
        )
        .values(allowed=True)
    )


async def test_the_reviewer_dataset_cells_read_back_fixed_off(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S85] 審核員的資料集三格固定關閉 (the API half)."""
    browser, _ = await admin(role_client, role_db)

    response = await browser.request("GET", MATRIX_PATH)

    assert response.status_code == 200, response.text
    cells = _cells(response.json()["data"])
    for key in DATASET_KEYS:
        assert cells[("reviewer", key)] == {"allowed": False, "fixed": True}, key
        assert cells[("project_leader", key)] == {"allowed": True, "fixed": False}, key


@pytest.mark.parametrize("key", DATASET_KEYS)
async def test_a_reviewer_dataset_cell_sent_on_is_refused(
    role_client: httpx.AsyncClient, role_db: AsyncSession, key: str
) -> None:
    """[06-02-S79] 審核員的資料集格送成開被拒絕."""
    browser, _ = await admin(role_client, role_db)

    response = await browser.request(
        "PUT",
        MATRIX_PATH,
        csrf=True,
        json={"version": 1, "cells": with_cell(initial_cells(), "reviewer", key, True)},
    )

    body = response.json()
    assert (response.status_code, body["code"]) == (400, "ADMIN_ROLE_MATRIX_INVALID"), response.text
    assert body["data"] is None
    assert [(e["field"], e["code"]) for e in body["errors"]] == [
        (f"cells.reviewer.{key}", "fixed_cell")
    ]
    assert await stored_rows(role_db) == INITIAL_ROWS
    assert ("task", "reviewer", key, False) in INITIAL_ROWS
    assert await stored_version(role_db) == 1
    assert await audit_count(role_db) == 0


async def test_a_stored_reviewer_dataset_cell_on_refuses_the_whole_matrix(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter
) -> None:
    """[06-02-S80] 存檔裡審核員的資料集格被打開也整份拒絕載入 (the API half)."""
    await unchecked(_turn_on("reviewer", "dataset.stats.view"))
    browser, _ = await admin(role_client, role_db)
    rows, audits = await stored_rows(role_db), await audit_count(role_db)
    assert ("task", "reviewer", "dataset.stats.view", True) in rows

    response = await browser.request("GET", MATRIX_PATH)

    assert_error(response, 409, "ADMIN_ROLE_MATRIX_STORED_INVALID")
    assert await stored_rows(role_db) == rows
    assert await stored_version(role_db) == 1
    assert await audit_count(role_db) == audits


async def test_the_matrix_loads_after_an_upgrade_over_reviewer_dataset_cells_on(
    matrix_db: AsyncEngine, role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S33] 升級後審核員的資料集三格不會讓矩陣載入失敗.

    The task layer read back after the upgrade also equals spec 06-02 §預設矩陣 第 2 條
    cell by cell.
    """
    async with matrix_db.begin() as conn:
        for key in DATASET_KEYS:
            await conn.execute(_turn_on("reviewer", key))
    await run_alembic(matrix_db, "downgrade", PRIOR_REVISION)
    await run_alembic(matrix_db, "upgrade", "head")
    browser, _ = await admin(role_client, role_db)

    response = await browser.request("GET", MATRIX_PATH)

    assert response.status_code == 200, response.text
    cells = _cells(response.json()["data"])
    for key in DATASET_KEYS:
        assert cells[("reviewer", key)] == {"allowed": False, "fixed": True}, key
    task_layer = {
        key: tuple(cells[(role, key)]["allowed"] for role in TASK_ROLES)
        for key in DEFAULT_TASK_MATRIX
    }
    assert task_layer == DEFAULT_TASK_MATRIX
