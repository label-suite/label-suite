"""Integration tests for the 26 task-layer cells outside the PRD ceiling (role-ceiling-fixed-cells).

Real routes, real authentication and the real permission matrix on the test database. A
task-layer cell outside the ceiling is a fixed cell: ``GET /api/v1/role-matrix`` marks it
``fixed: true`` and off, ``PUT`` refuses it sent on as ``fixed_cell`` before the database is
touched, and a stored matrix holding it on is refused as a whole. The project leader
reviewing as a reviewer is inside the ceiling and stays changeable (api-contract
§getRoleMatrix, §updateRoleMatrix; spec ``role-settings`` and ``role-permission-matrix``).
A damaged matrix is written with ``unchecked``, which also restores it afterwards.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditEvent
from app.core.permissions import PERMISSION_REGISTRY, PermissionKey
from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion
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
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.users import admin

pytestmark = pytest.mark.integration

TASK_ROLES = ("project_leader", "reviewer", "annotator")

# The 26 cells (spec 06-02 §固定格不能改 第 6 條), in display order.
OUTSIDE_CEILING: list[tuple[str, str]] = [
    ("annotator", "task.detail.view"),
    ("reviewer", "task.detail.edit"),
    ("annotator", "task.detail.edit"),
    ("reviewer", "task.members.manage"),
    ("annotator", "task.members.manage"),
    ("reviewer", "task.lifecycle.manage"),
    ("annotator", "task.lifecycle.manage"),
    ("reviewer", "task.delete"),
    ("annotator", "task.delete"),
    ("project_leader", "annotation.annotate"),
    ("reviewer", "annotation.annotate"),
    ("annotator", "annotation.review"),
    ("reviewer", "annotation.exception.resolve"),
    ("annotator", "annotation.exception.resolve"),
    ("reviewer", "annotation.dispute.adjudicate"),
    ("annotator", "annotation.dispute.adjudicate"),
    ("reviewer", "dataset.stats.view"),
    ("annotator", "dataset.stats.view"),
    ("reviewer", "dataset.quality.view"),
    ("annotator", "dataset.quality.view"),
    ("reviewer", "dataset.export"),
    ("annotator", "dataset.export"),
    ("reviewer", "dataset.ingestion.view"),
    ("annotator", "dataset.ingestion.view"),
    ("reviewer", "dataset.ingestion.create"),
    ("annotator", "dataset.ingestion.create"),
]
PENDING_TASK_KEYS = (
    "task.lifecycle.manage",
    "task.delete",
    "annotation.exception.resolve",
    "annotation.dispute.adjudicate",
)


async def _matrix(browser: Browser) -> dict[str, Any]:
    response = await browser.request("GET", MATRIX_PATH)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


def _cells(data: dict[str, Any]) -> dict[tuple[str, str], dict[str, bool]]:
    return {
        (c["roleKey"], c["permissionKey"]): {"allowed": c["allowed"], "fixed": c["fixed"]}
        for c in data["cells"]
    }


async def _save(browser: Browser, cells: list[dict[str, Any]], version: int = 1) -> httpx.Response:
    return await browser.request(
        "PUT", MATRIX_PATH, csrf=True, json={"version": version, "cells": cells}
    )


async def _refused(db: AsyncSession, response: httpx.Response) -> list[tuple[str, str]]:
    """Assert a ``400`` that wrote nothing; return each error's ``(field, code)``."""
    assert (response.status_code, response.json()["code"]) == (
        400,
        "ADMIN_ROLE_MATRIX_INVALID",
    ), response.text
    assert response.json()["data"] is None
    assert await stored_version(db) == 1
    assert await stored_rows(db) == INITIAL_ROWS
    assert await audit_count(db) == 0
    return [(e["field"], e["code"]) for e in response.json()["errors"]]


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


# --- reading ---------------------------------------------------------------------------


async def test_the_cells_outside_the_ceiling_read_back_fixed_off(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """上限外的任務層格固定關閉."""
    # The API half of 06-02-S78; the screen half is its main layer (tasks 3.3 and 4.3).
    browser, _ = await admin(role_client, role_db)

    cells = _cells(await _matrix(browser))

    for cell in (
        ("annotator", "task.detail.view"),
        ("reviewer", "task.delete"),
        ("reviewer", "annotation.exception.resolve"),
    ):
        assert cells[cell] == {"allowed": False, "fixed": True}, cell


async def test_the_task_role_columns_hold_exactly_26_fixed_cells(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """任務角色欄恰有 26 個固定格 (the API half)."""
    browser, _ = await admin(role_client, role_db)

    data = await _matrix(browser)

    fixed = [
        (c["roleKey"], c["permissionKey"], c["allowed"])
        for c in data["cells"]
        if c["fixed"] and c["roleKey"] in TASK_ROLES
    ]
    assert [(role, key) for role, key, _ in fixed] == OUTSIDE_CEILING
    assert {allowed for _, _, allowed in fixed} == {False}


async def test_the_cells_outside_the_ceiling_start_at_their_permanent_value(
    matrix_db: AsyncEngine,
) -> None:
    """上限外的任務層格初始值就是永久值.

    ``matrix_db`` is the database upgraded to head with the admin-group migration's seed,
    as the seed parity test reads it.
    """
    async with matrix_db.connect() as conn:
        rows = await conn.execute(
            select(
                AdminRolePermission.role_key,
                AdminRolePermission.permission_key,
                AdminRolePermission.allowed,
            ).where(AdminRolePermission.role_type == "task")
        )
        stored = {(role, key): bool(allowed) for role, key, allowed in rows}
        versions = list((await conn.execute(select(AdminRolePermissionVersion.version))).scalars())

    for role, key in OUTSIDE_CEILING:
        permanent = PERMISSION_REGISTRY[PermissionKey(key)]
        assert stored[(role, key)] is False, (role, key)
        assert stored[(role, key)] is permanent.fixed[role], (role, key)
    assert versions == [1]


# --- saving ----------------------------------------------------------------------------


async def test_a_cell_outside_the_ceiling_sent_on_is_refused(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """上限外的格送成開被拒絕."""
    # The API half of 06-02-S79; the notice is its screen half (tasks 3.3 and 4.3).
    browser, _ = await admin(role_client, role_db)

    response = await _save(
        browser, with_cell(initial_cells(), "reviewer", "task.detail.edit", True)
    )

    assert await _refused(role_db, response) == [("cells.reviewer.task.detail.edit", "fixed_cell")]


async def test_a_stale_version_with_a_cell_sent_on_is_refused_as_invalid_first(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """版本不對時送成開也先回內容不合法."""
    browser, _ = await admin(role_client, role_db)
    cells = with_cell(initial_cells(), "annotator", "dataset.stats.view", True)

    response = await _save(browser, cells, version=7)

    assert await _refused(role_db, response) == [
        ("cells.annotator.dataset.stats.view", "fixed_cell")
    ]


async def test_three_cells_sent_on_are_named_in_display_order(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """多格不合法時只點名第一格."""
    # The API half of 06-02-S75; naming the first cell is its screen half (task 3.3).
    browser, _ = await admin(role_client, role_db)
    cells = initial_cells()
    for role, key in (
        ("annotator", "task.detail.edit"),
        ("reviewer", "task.detail.edit"),
        ("annotator", "task.detail.view"),
    ):
        cells = with_cell(cells, role, key, True)

    response = await _save(browser, cells)

    assert await _refused(role_db, response) == [
        ("cells.annotator.task.detail.view", "fixed_cell"),
        ("cells.reviewer.task.detail.edit", "fixed_cell"),
        ("cells.annotator.task.detail.edit", "fixed_cell"),
    ]


async def test_the_leader_reviewing_as_reviewer_turns_on_and_saves(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """專案負責人的以審核員身分審核打得開; 專案負責人的以審核員身分審核存得下."""
    # The API half of 06-02-S82 and S83; the screen half is their main layer (3.3, 4.3).
    browser, _ = await admin(role_client, role_db)
    cell = ("project_leader", "annotation.review")
    assert _cells(await _matrix(browser))[cell] == {"allowed": False, "fixed": False}

    response = await _save(browser, with_cell(initial_cells(), *cell, True))

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["changed"] is True
    assert data["matrix"]["version"] == 2
    assert _cells(data["matrix"])[cell] == {"allowed": True, "fixed": False}
    assert await stored_version(role_db) == 2
    await role_db.commit()
    events = list((await role_db.execute(select(AuditEvent))).scalars())
    assert [e.payload_summary["details"]["cells"] for e in events] == [
        [{"role": "project_leader", "key": "annotation.review", "before": False, "after": True}]
    ]


async def test_pending_task_keys_keep_their_cells_with_fixed_and_changeable_ones(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """待啟用的鍵仍有適用列."""
    # The API half of 06-02-S40; the screen half is its main layer (tasks 3.2 and 4.3).
    browser, _ = await admin(role_client, role_db)
    data = await _matrix(browser)
    cells = _cells(data)

    disabled = {key["key"] for key in data["keys"] if not key["enabled"]}
    assert disabled == {*PENDING_TASK_KEYS, "admin.platform_overview.view"}
    assert sum(c["permissionKey"] == "admin.platform_overview.view" for c in data["cells"]) == 2
    for key in PENDING_TASK_KEYS:
        assert {role for role, k in cells if k == key} == set(TASK_ROLES), key
        assert cells[("project_leader", key)]["fixed"] is False, key
        assert cells[("reviewer", key)] == {"allowed": False, "fixed": True}, key
        assert cells[("annotator", key)] == {"allowed": False, "fixed": True}, key

    refused = await _save(browser, with_cell(initial_cells(), "reviewer", "task.delete", True))
    assert await _refused(role_db, refused) == [("cells.reviewer.task.delete", "fixed_cell")]

    saved = await _save(browser, with_cell(initial_cells(), "project_leader", "task.delete", False))
    assert saved.status_code == 200, saved.text
    assert saved.json()["data"]["changed"] is True
    assert ("task", "project_leader", "task.delete", False) in await stored_rows(role_db)


# --- a stored matrix holding a cell outside the ceiling on -----------------------------


async def test_a_stored_cell_outside_the_ceiling_on_refuses_the_whole_matrix(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter
) -> None:
    """存檔裡上限外的格被打開也整份拒絕載入."""
    # The API half of 06-02-S80; the banner is its screen half (tasks 3.3 and 4.3).
    await unchecked(_turn_on("annotator", "task.detail.view"))
    browser, _ = await admin(role_client, role_db)
    rows, audits = await stored_rows(role_db), await audit_count(role_db)
    assert ("task", "annotator", "task.detail.view", True) in rows

    read = await browser.request("GET", MATRIX_PATH)
    save = await _save(
        browser, with_cell(initial_cells(), "project_leader", "annotation.review", True)
    )

    for response in (read, save):
        assert_error(response, 409, "ADMIN_ROLE_MATRIX_STORED_INVALID")
    assert await stored_rows(role_db) == rows
    assert await stored_version(role_db) == 1
    assert await audit_count(role_db) == audits
