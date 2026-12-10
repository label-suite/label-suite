"""Integration tests for a save that is refused or fails (api-contract §updateRoleMatrix).

A stale version is ``409 ADMIN_ROLE_MATRIX_CONFLICT``; a missing version row, a broken
role-settings cell of the system admin and a demoted caller are ``403``; a stored matrix
that cannot be trusted is ``409 ADMIN_ROLE_MATRIX_STORED_INVALID``; a failure while
writing rolls the matrix, the version and the audit record back together. None of them
writes anything (design D2, D3, D6).

The failures come from a trigger on the test database that refuses audit records
(dropped in ``finally``) and from a repository subclass handed to the service's
constructor; nothing in ``app`` is patched or overridden.
"""

import asyncio
import logging
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, insert, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import PermissionDeniedError
from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion
from app.modules.admin.repository import AdminRolePermissionRepository
from app.modules.admin.schemas import RoleMatrixUpdateRequest
from app.modules.admin.service import RoleSettingsService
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
from tests.support.profile import assert_error, set_user
from tests.support.users import admin, member, refused_audit_writes

pytestmark = pytest.mark.integration

SERVICE_LOGGER = "app.modules.admin.service.role_settings"
CHANGED = with_cell(initial_cells(), "project_leader", "annotation.review", True)


async def _save(
    browser: Browser, version: int = 1, cells: list[dict[str, Any]] = CHANGED, **kwargs: Any
) -> httpx.Response:
    csrf = kwargs.pop("csrf", True)
    return await browser.request(
        "PUT", MATRIX_PATH, csrf=csrf, json={"version": version, "cells": cells}, **kwargs
    )


async def _nothing_written(db: AsyncSession, *, version: int | None = 1, audits: int = 0) -> None:
    assert await stored_version(db) == version
    assert await stored_rows(db) == INITIAL_ROWS
    assert await audit_count(db) == audits


def _turn(role: str, key: str, allowed: bool) -> Any:
    return (
        update(AdminRolePermission)
        .where(
            AdminRolePermission.role_type == "system",
            AdminRolePermission.role_key == role,
            AdminRolePermission.permission_key == key,
        )
        .values(allowed=allowed)
    )


class _VanishingVersion(AdminRolePermissionRepository):
    """Deletes the version row right before the lock, after authorization passed."""

    def __init__(self, db: AsyncSession) -> None:
        super().__init__(db)
        self._db = db

    async def lock_version(self, expected: int) -> bool:
        await self._db.execute(delete(AdminRolePermissionVersion))
        return await super().lock_version(expected)


async def test_a_stale_version_is_a_conflict_and_writes_nothing(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S49] ``409 ADMIN_ROLE_MATRIX_CONFLICT`` for a version that is not current."""
    browser, _ = await admin(role_client, role_db)

    response = await _save(browser, version=7)

    assert_error(response, 409, "ADMIN_ROLE_MATRIX_CONFLICT")
    await _nothing_written(role_db)


async def test_a_conflict_never_overwrites_the_other_admins_save(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S51] B's save on the old version loses; A's version 2 and one record stay."""
    a, _ = await admin(role_client, role_db)
    b, _ = await admin(role_client, role_db, email="admin-b@example.com")
    assert (await _save(a)).status_code == 200

    response = await _save(b, cells=with_cell(initial_cells(), "user", "task.create", False))

    assert_error(response, 409, "ADMIN_ROLE_MATRIX_CONFLICT")
    rows = await stored_rows(role_db)
    assert ("task", "project_leader", "annotation.review", True) in rows
    assert ("system", "user", "task.create", True) in rows
    assert await stored_version(role_db) == 2
    assert await audit_count(role_db) == 1


async def test_two_saves_of_the_same_version_at_once_leave_exactly_one_winner(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S51] Overlapping saves on one version: one 200, one conflict, one audit record."""
    a, _ = await admin(role_client, role_db)
    b, _ = await admin(role_client, role_db, email="admin-b@example.com")
    cells_a = CHANGED
    cells_b = with_cell(initial_cells(), "user", "task.create", False)

    responses = await asyncio.gather(_save(a, cells=cells_a), _save(b, cells=cells_b))

    assert sorted(r.status_code for r in responses) == [200, 409]
    won, lost = (0, 1) if responses[0].status_code == 200 else (1, 0)
    assert_error(responses[lost], 409, "ADMIN_ROLE_MATRIX_CONFLICT")
    won_cells = (cells_a, cells_b)[won]
    expected = {(c["roleKey"], c["permissionKey"]): c["allowed"] for c in won_cells}
    rows = await stored_rows(role_db)
    assert {(r, k): v for _, r, k, v in rows} == expected
    assert await stored_version(role_db) == 2
    assert await audit_count(role_db) == 1


async def test_a_missing_version_row_refuses_the_save_as_no_permission(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter
) -> None:
    # The API half of 06-02-S50; the no-permission screen is its main layer (task 7.2).
    await unchecked(delete(AdminRolePermissionVersion))
    browser, _ = await admin(role_client, role_db)

    response = await _save(browser)

    assert_error(response, 403, "PERMISSION_DENIED")
    await _nothing_written(role_db, version=None)


async def test_a_version_row_vanishing_after_authorization_is_no_permission(
    role_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    # Authorization already passed: the service is called the way the router calls it.
    service = RoleSettingsService(role_db, matrix=_VanishingVersion(role_db))
    principal = Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role="super_admin")
    request = RoleMatrixUpdateRequest.model_validate({"version": 1, "cells": CHANGED})
    caplog.set_level(logging.WARNING, logger=SERVICE_LOGGER)

    with pytest.raises(PermissionDeniedError):
        await service.save_matrix(principal, request)

    await _nothing_written(role_db)
    messages = [r.getMessage() for r in caplog.records if r.name == SERVICE_LOGGER]
    assert messages == ["roleMatrix=version_missing"]


@pytest.mark.parametrize("key", ["admin.role_settings.view", "admin.role_settings.manage"])
async def test_a_broken_role_settings_cell_of_the_admin_refuses_the_save(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter, key: str
) -> None:
    await unchecked(_turn("super_admin", key, False))
    browser, _ = await admin(role_client, role_db)
    before = await stored_rows(role_db)

    response = await _save(browser)

    assert_error(response, 403, "PERMISSION_DENIED")
    assert await stored_rows(role_db) == before
    assert await stored_version(role_db) == 1
    assert await audit_count(role_db) == 0


async def test_an_untrusted_stored_matrix_found_after_the_lock_refuses_the_save(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter
) -> None:
    # The API half of 06-02-S76; dropping the draft is its main layer (task 7.2).
    await unchecked(
        insert(AdminRolePermission).values(
            role_type="system", role_key="user", permission_key="legacy.removed.view", allowed=True
        )
    )
    browser, _ = await admin(role_client, role_db)
    before = await stored_rows(role_db)

    response = await _save(browser)

    assert_error(response, 409, "ADMIN_ROLE_MATRIX_STORED_INVALID")
    assert await stored_rows(role_db) == before
    assert await stored_version(role_db) == 1
    assert await audit_count(role_db) == 0


async def test_a_demoted_admin_cannot_save_with_the_same_sign_in(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S25] Demoted after reading, the next save is ``403`` and writes nothing."""
    browser, user = await admin(role_client, role_db)
    assert (await browser.request("GET", MATRIX_PATH)).status_code == 200
    await set_user(role_db, user.id, role="user")

    response = await _save(browser)

    assert_error(response, 403, "PERMISSION_DENIED")
    await _nothing_written(role_db)


async def test_no_failed_or_unchanged_save_writes_an_audit_record(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S60] A 400, a 409, a 500 and an unchanged save leave the audit log empty."""
    browser, _ = await admin(role_client, role_db)

    invalid = await _save(browser, cells=with_cell(CHANGED, "user", "dashboard.view", False))
    conflict = await _save(browser, version=9)
    unchanged = await _save(browser, cells=initial_cells())
    async with refused_audit_writes(role_db):
        failed = await _save(browser)

    assert [r.status_code for r in (invalid, conflict, unchanged, failed)] == [400, 409, 200, 500]
    assert unchanged.json()["data"]["changed"] is False
    await _nothing_written(role_db)


async def test_an_audit_write_failure_rolls_the_whole_save_back(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await admin(role_client, role_db)

    async with refused_audit_writes(role_db):
        response = await _save(browser)

    assert_error(response, 500, "INTERNAL_ERROR")
    await _nothing_written(role_db)


async def test_without_signing_in_a_save_is_401(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    response = await role_client.put(MATRIX_PATH, json={"version": 1, "cells": CHANGED})

    assert_error(response, 401, "AUTH_REQUIRED")
    await _nothing_written(role_db)


async def test_a_save_without_the_csrf_header_is_refused(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await admin(role_client, role_db)

    response = await _save(browser, csrf=False)

    assert_error(response, 403, "CSRF_FAILED")
    await _nothing_written(role_db)


async def test_a_platform_member_gets_403_not_422_for_a_malformed_body(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await member(role_client, role_db)

    response = await browser.request("PUT", MATRIX_PATH, csrf=True, json={"version": "x"})

    assert_error(response, 403, "PERMISSION_DENIED")
    await _nothing_written(role_db)


async def test_an_annotator_cannot_save_and_reads_nothing_back(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[答案隔離] An annotator is a platform member: refused before the body is read."""
    browser, _ = await member(role_client, role_db, email="annotator@example.com")

    response = await _save(browser)

    assert_error(response, 403, "PERMISSION_DENIED")
    for word in ("task", "dataset", "annotation", "answer", "gold"):
        assert word not in response.text.lower()
    await _nothing_written(role_db)
