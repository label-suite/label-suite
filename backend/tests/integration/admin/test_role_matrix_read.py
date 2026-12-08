"""Integration tests for ``GET /api/v1/role-matrix`` (api-contract §getRoleMatrix).

Real routes, real authentication and the real permission matrix on the test database.
The endpoint asks for ``admin.role_settings.view`` and ``.manage`` together, returns the
whole stored matrix in display order, and refuses a stored matrix it cannot trust as a
whole (``409 ADMIN_ROLE_MATRIX_STORED_INVALID``) without writing anything. A damaged
matrix is written past the fixed-cell CHECK with ``unchecked`` (design D14).
"""

import logging
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, insert, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import ColumnElement

from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion
from tests.integration.admin.conftest import (
    MATRIX_PATH,
    UncheckedWriter,
    audit_count,
    stored_rows,
    stored_version,
)
from tests.support.profile import assert_error
from tests.support.users import admin, member

pytestmark = pytest.mark.integration

SECTIONS = ["account", "dashboard", "task_management", "annotation", "dataset", "admin"]
ROLES = [
    {"key": "user", "layer": "system"},
    {"key": "super_admin", "layer": "system"},
    {"key": "project_leader", "layer": "task"},
    {"key": "reviewer", "layer": "task"},
    {"key": "annotator", "layer": "task"},
]
PENDING = {
    "task.lifecycle.manage": 3,
    "task.delete": 3,
    "annotation.exception.resolve": 3,
    "annotation.dispute.adjudicate": 3,
    "admin.platform_overview.view": 2,
}
SERVICE_LOGGER = "app.modules.admin.service.role_settings"
STORED_INVALID = {
    "en": "The saved permission settings are invalid and cannot be shown",
    "zh-TW": "已儲存的權限設定有問題，整份無法顯示",
}


def _cell(role_type: str, role_key: str, key: str) -> ColumnElement[bool]:
    return (
        (AdminRolePermission.role_type == role_type)
        & (AdminRolePermission.role_key == role_key)
        & (AdminRolePermission.permission_key == key)
    )


def _turn(role_type: str, role_key: str, key: str, allowed: bool) -> Any:
    return (
        update(AdminRolePermission).where(_cell(role_type, role_key, key)).values(allowed=allowed)
    )


def _add(role_type: str, role_key: str, key: str) -> Any:
    return insert(AdminRolePermission).values(
        role_type=role_type, role_key=role_key, permission_key=key, allowed=True
    )


async def _matrix(client: httpx.AsyncClient, db: AsyncSession) -> dict[str, Any]:
    browser, _ = await admin(client, db)
    response = await browser.request("GET", MATRIX_PATH)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def test_the_matrix_has_62_applicable_cells_and_no_cross_layer_cell(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S30] 10 platform keys x 2 system roles and 14 task keys x 3 task roles."""
    data = await _matrix(role_client, role_db)

    assert set(data) == {"version", "roles", "keys", "cells"}
    assert data["version"] == 1
    assert data["roles"] == ROLES
    layers = {key["key"]: key["layer"] for key in data["keys"]}
    role_layers = {role["key"]: role["layer"] for role in data["roles"]}
    assert len(data["cells"]) == 62
    assert all(layers[c["permissionKey"]] == role_layers[c["roleKey"]] for c in data["cells"])
    assert sum(layers[c["permissionKey"]] == "system" for c in data["cells"]) == 20
    assert all(set(c) == {"roleKey", "permissionKey", "allowed", "fixed"} for c in data["cells"])


async def test_the_24_keys_come_in_the_six_sections_in_order(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    # The API half of 06-02-S31; the screen half is the scenario's main layer (task 6.2).
    data = await _matrix(role_client, role_db)

    keys = data["keys"]
    assert len(keys) == 24
    sections = [key["section"] for key in keys]
    assert sorted(sections, key=SECTIONS.index) == sections
    assert set(sections) == set(SECTIONS)
    order = [
        (key["key"], role)
        for key in keys
        for role in ("user", "super_admin", *("project_leader", "reviewer", "annotator"))
    ]
    positions = [order.index((c["permissionKey"], c["roleKey"])) for c in data["cells"]]
    assert positions == sorted(positions)


async def test_pending_keys_are_disabled_and_keep_their_cells(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    # The API half of 06-02-S40; the screen half is the scenario's main layer (task 6.2).
    data = await _matrix(role_client, role_db)

    disabled = {key["key"] for key in data["keys"] if not key["enabled"]}
    assert disabled == set(PENDING)
    counts = {key: sum(c["permissionKey"] == key for c in data["cells"]) for key in PENDING}
    assert counts == PENDING


async def test_fixed_cells_are_marked_and_hold_their_fixed_values(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    data = await _matrix(role_client, role_db)

    fixed = {(c["roleKey"], c["permissionKey"]): c["allowed"] for c in data["cells"] if c["fixed"]}
    assert len(fixed) == 12
    assert fixed[("super_admin", "admin.role_settings.manage")] is True
    assert fixed[("user", "admin.role_settings.view")] is False
    assert fixed[("user", "dashboard.view")] is True


async def test_an_unknown_stored_key_refuses_the_whole_matrix_and_writes_nothing(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter
) -> None:
    # The API half of 06-02-S06, S07 and S09; the screen half is their main layer (task 6.2).
    await unchecked(_add("system", "user", "legacy.removed.view"))
    browser, _ = await admin(role_client, role_db)
    rows, version, audits = (
        await stored_rows(role_db),
        await stored_version(role_db),
        (await audit_count(role_db)),
    )

    first = await browser.request("GET", MATRIX_PATH)
    again = await browser.request("GET", MATRIX_PATH)

    for response in (first, again):
        assert_error(response, 409, "ADMIN_ROLE_MATRIX_STORED_INVALID")
        assert "legacy.removed.view" not in response.text
    assert await stored_rows(role_db) == rows
    assert ("system", "user", "legacy.removed.view", True) in rows
    assert await stored_version(role_db) == version == 1
    assert await audit_count(role_db) == audits


async def test_a_changed_ordinary_fixed_cell_refuses_the_whole_matrix(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter
) -> None:
    # 06-02-S10 (1); the main layer is the screen test of task 6.2 (design D14).
    await unchecked(_turn("system", "super_admin", "admin.user_management.view", False))
    browser, _ = await admin(role_client, role_db)

    response = await browser.request("GET", MATRIX_PATH)

    assert_error(response, 409, "ADMIN_ROLE_MATRIX_STORED_INVALID")


@pytest.mark.parametrize("key", ["admin.role_settings.view", "admin.role_settings.manage"])
async def test_a_broken_role_settings_cell_of_the_admin_is_refused_as_no_permission(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter, key: str
) -> None:
    # 06-02-S10 (2) with the view cell, and the spec's "讀取時『編輯並儲存』那一格壞掉也被拒絕"
    # with the manage cell; the main layer of S10 is the screen test of task 6.2 (D14).
    await unchecked(_turn("system", "super_admin", key, False))
    browser, _ = await admin(role_client, role_db)

    response = await browser.request("GET", MATRIX_PATH)

    assert_error(response, 403, "PERMISSION_DENIED")


@pytest.mark.parametrize(
    "damage",
    [
        delete(AdminRolePermission).where(_cell("task", "reviewer", "task.detail.view")),
        _add("system", "user", "task.detail.view"),
        _add("task", "guest", "task.detail.view"),
    ],
    ids=["missing cell", "cross-layer row", "unknown role"],
)
async def test_a_stored_matrix_missing_a_cell_or_holding_a_stray_row_is_refused(
    role_client: httpx.AsyncClient,
    role_db: AsyncSession,
    unchecked: UncheckedWriter,
    damage: Any,
) -> None:
    await unchecked(damage)
    browser, _ = await admin(role_client, role_db)
    rows = await stored_rows(role_db)

    response = await browser.request("GET", MATRIX_PATH)

    assert_error(response, 409, "ADMIN_ROLE_MATRIX_STORED_INVALID")
    assert await stored_rows(role_db) == rows


async def test_an_untrusted_matrix_logs_one_warning_with_counts_only(
    role_client: httpx.AsyncClient,
    role_db: AsyncSession,
    unchecked: UncheckedWriter,
    caplog: pytest.LogCaptureFixture,
) -> None:
    await unchecked(
        _add("system", "user", "legacy.removed.view"),
        _turn("system", "super_admin", "admin.user_management.view", False),
    )
    browser, _ = await admin(role_client, role_db)
    caplog.set_level(logging.WARNING, logger=SERVICE_LOGGER)

    await browser.request("GET", MATRIX_PATH)

    messages = [r.getMessage() for r in caplog.records if r.name == SERVICE_LOGGER]
    assert messages == [
        "roleMatrix=stored_invalid unknownKeys=1 fixedCells=1 missing=0 misplaced=0"
    ]


async def test_a_missing_version_row_is_refused_as_no_permission(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter
) -> None:
    # The GET /api/v1/role-matrix half of "版本資料不存在時讀取也被拒絕".
    await unchecked(delete(AdminRolePermissionVersion))
    browser, _ = await admin(role_client, role_db)

    response = await browser.request("GET", MATRIX_PATH)

    assert_error(response, 403, "PERMISSION_DENIED")


async def test_without_signing_in_the_matrix_is_401(role_client: httpx.AsyncClient) -> None:
    response = await role_client.get(MATRIX_PATH)

    assert_error(response, 401, "AUTH_REQUIRED")


async def test_a_platform_member_reads_no_matrix_data(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S24] ``403`` with ``data`` and ``errors`` null and no key or version inside."""
    browser, _ = await member(role_client, role_db)

    response = await browser.request("GET", MATRIX_PATH)

    assert_error(response, 403, "PERMISSION_DENIED")
    for word in ("dataset.export", "account.profile.view", "version", "cells", "roleKey"):
        assert word not in response.text


async def test_an_annotator_gets_no_matrix_and_no_task_data(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[答案隔離] An annotator is a platform member: refused before anything is read."""
    browser, _ = await member(role_client, role_db, email="annotator@example.com")

    response = await browser.request("GET", MATRIX_PATH)

    body = assert_error(response, 403, "PERMISSION_DENIED")
    assert set(body) == {"success", "code", "message", "data", "timestamp", "traceId", "errors"}
    for word in ("task", "dataset", "annotation", "answer", "gold"):
        assert word not in response.text.lower()


@pytest.mark.parametrize("locale", ["en", "zh-TW"])
async def test_the_stored_invalid_message_follows_accept_language(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter, locale: str
) -> None:
    await unchecked(_add("system", "user", "legacy.removed.view"))
    browser, _ = await admin(role_client, role_db)

    response = await browser.request("GET", MATRIX_PATH, headers={"Accept-Language": locale})

    body = assert_error(response, 409, "ADMIN_ROLE_MATRIX_STORED_INVALID")
    assert body["message"] == STORED_INVALID[locale]
    assert response.headers["Content-Language"] == locale
