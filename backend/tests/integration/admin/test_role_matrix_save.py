"""Integration tests for a successful ``PUT /api/v1/role-matrix`` (api-contract §updateRoleMatrix).

A save sends the version it read and the whole matrix. Only cells that differ from the
stored rows are written; then the version goes up by one and one ``role_permission.updated``
audit record is written in the same transaction. A save that changes nothing writes
nothing and answers ``changed: false`` (design D1-D3).
"""

import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.core.auth import Principal
from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion
from app.modules.admin.schemas import RoleMatrixUpdateRequest
from app.modules.admin.service.role_settings import RoleSettingsService
from tests.integration.admin.conftest import (
    INITIAL_ROWS,
    MATRIX_PATH,
    audit_count,
    initial_cells,
    stored_rows,
    stored_version,
    with_cell,
    without_cell,
)
from tests.support.browser import Browser
from tests.support.users import admin

pytestmark = pytest.mark.integration


async def _save(browser: Browser, version: int, cells: list[dict[str, Any]]) -> httpx.Response:
    return await browser.request(
        "PUT", MATRIX_PATH, csrf=True, json={"version": version, "cells": cells}
    )


def _value(matrix: dict[str, Any], role: str, key: str) -> bool:
    (cell,) = [c for c in matrix["cells"] if (c["roleKey"], c["permissionKey"]) == (role, key)]
    allowed: bool = cell["allowed"]
    return allowed


async def _audits(db: AsyncSession) -> list[AuditEvent]:
    await db.commit()
    query = select(AuditEvent).order_by(AuditEvent.id).execution_options(populate_existing=True)
    return list((await db.execute(query)).scalars())


async def test_a_changed_save_raises_the_version_and_returns_the_new_matrix(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    # The API half of 06-02-S12 and S55; the screen half is their main layer (task 7.2).
    browser, _ = await admin(role_client, role_db)

    response = await _save(
        browser, 1, with_cell(initial_cells(), "project_leader", "annotation.review", True)
    )

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert set(data) == {"changed", "matrix"}
    assert data["changed"] is True
    assert data["matrix"]["version"] == 2
    assert len(data["matrix"]["cells"]) == 62
    assert _value(data["matrix"], "project_leader", "annotation.review") is True
    assert await stored_version(role_db) == 2


async def test_a_saved_value_is_what_the_next_read_returns(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    # The API half of 06-02-S11; the browser journey is its main layer (task 10.1).
    browser, _ = await admin(role_client, role_db)
    await _save(browser, 1, with_cell(initial_cells(), "project_leader", "annotation.review", True))

    response = await browser.request("GET", MATRIX_PATH)

    matrix = response.json()["data"]
    assert matrix["version"] == 2
    assert _value(matrix, "project_leader", "annotation.review") is True
    assert len(matrix["keys"]) == 24
    assert len(matrix["cells"]) == 62


async def test_every_save_must_carry_the_version(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    # The API half of 06-02-S47; the body the screen sends is its main layer (task 7.2).
    browser, _ = await admin(role_client, role_db)

    missing = await browser.request("PUT", MATRIX_PATH, csrf=True, json={"cells": initial_cells()})
    unchanged = await _save(browser, 1, initial_cells())

    assert missing.status_code == 422
    assert [(e["field"], e["code"]) for e in missing.json()["errors"]] == [("version", "missing")]
    assert unchanged.status_code == 200
    assert unchanged.json()["data"]["matrix"]["version"] == 1


async def test_a_cell_changed_and_changed_back_is_no_change(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S48] Same version, same values: ``changed`` false, no version, no audit."""
    browser, _ = await admin(role_client, role_db)
    cells = with_cell(initial_cells(), "project_leader", "annotation.review", True)
    cells = with_cell(cells, "project_leader", "annotation.review", False)

    response = await _save(browser, 1, cells)

    data = response.json()["data"]
    assert data["changed"] is False
    assert data["matrix"]["version"] == 1
    assert await stored_version(role_db) == 1
    assert await stored_rows(role_db) == INITIAL_ROWS
    assert await audit_count(role_db) == 0


async def test_the_audit_record_lands_with_the_matrix(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S57] One record: the actor, version 1 to 2 and exactly the changed cell."""
    browser, user = await admin(role_client, role_db)

    await _save(browser, 1, with_cell(initial_cells(), "project_leader", "annotation.review", True))

    (event,) = await _audits(role_db)
    assert (event.action, event.target_type, event.target_id) == (
        "role_permission.updated",
        "role_permission_matrix",
        "1",
    )
    assert (event.actor_user_id, event.actor_role, event.task_id) == (user.id, "super_admin", None)
    assert event.payload_summary == {
        "changes": {"version": {"from": 1, "to": 2}},
        "details": {
            "cells": [
                {
                    "role": "project_leader",
                    "key": "annotation.review",
                    "before": False,
                    "after": True,
                }
            ]
        },
    }
    assert ("task", "project_leader", "annotation.review", True) in await stored_rows(role_db)
    assert await stored_version(role_db) == 2


async def test_the_audit_difference_is_computed_from_the_stored_rows(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S58] Of 62 cells sent, only the one that differs is recorded."""
    browser, _ = await admin(role_client, role_db)
    cells = with_cell(initial_cells(), "user", "task.create", False)
    await _save(browser, 1, cells)

    await _save(browser, 2, with_cell(cells, "project_leader", "annotation.review", True))

    events = await _audits(role_db)
    assert [e.payload_summary["details"]["cells"] for e in events] == [
        [{"role": "user", "key": "task.create", "before": True, "after": False}],
        [{"role": "project_leader", "key": "annotation.review", "before": False, "after": True}],
    ]


async def test_changing_a_cell_and_changing_it_back_restores_the_initial_matrix(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S34] Two saves later the 62 cells equal the initial matrix again."""
    browser, _ = await admin(role_client, role_db)
    await _save(browser, 1, with_cell(initial_cells(), "project_leader", "annotation.review", True))

    response = await _save(browser, 2, initial_cells())

    assert response.json()["data"]["changed"] is True
    assert response.json()["data"]["matrix"]["version"] == 3
    assert await stored_rows(role_db) == INITIAL_ROWS
    assert await audit_count(role_db) == 2


async def test_missing_cells_of_a_pending_key_keep_their_stored_values(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await admin(role_client, role_db)
    cells = initial_cells()
    for role in ("project_leader", "reviewer", "annotator"):
        cells = without_cell(cells, role, "task.lifecycle.manage")

    response = await _save(
        browser, 1, with_cell(cells, "project_leader", "annotation.review", True)
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["changed"] is True
    rows = await stored_rows(role_db)
    lifecycle = [row for row in rows if row[2] == "task.lifecycle.manage"]
    assert lifecycle == [r for r in INITIAL_ROWS if r[2] == "task.lifecycle.manage"]


_STAMP = datetime(2020, 3, 4, 5, 6, 7, tzinfo=UTC)


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


class _CountingClock:
    """A fixed clock that counts how often it is read."""

    def __init__(self) -> None:
        self.reads = 0

    def __call__(self) -> datetime:
        self.reads += 1
        return _STAMP


async def _save_with_clock(
    db: AsyncSession, user_id: uuid.UUID, cells: list[dict[str, Any]]
) -> tuple[_CountingClock, bool]:
    clock = _CountingClock()
    principal = Principal(user_id=user_id, session_id=uuid.uuid4(), role="super_admin")
    request = RoleMatrixUpdateRequest.model_validate({"version": 1, "cells": cells})
    result = await RoleSettingsService(db, clock=clock).save_matrix(principal, request)
    return clock, result.changed


async def test_a_save_stamps_the_audit_event_and_the_rows_with_one_time(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    _, user = await admin(role_client, role_db)

    clock, changed = await _save_with_clock(
        role_db, user.id, with_cell(initial_cells(), "project_leader", "annotation.review", True)
    )

    assert changed is True
    assert clock.reads == 1
    (event,) = await _audits(role_db)
    cell_query = (
        select(AdminRolePermission.updated_at)
        .where(
            AdminRolePermission.role_key == "project_leader",
            AdminRolePermission.permission_key == "annotation.review",
        )
        .execution_options(populate_existing=True)
    )
    version_query = select(AdminRolePermissionVersion.updated_at).execution_options(
        populate_existing=True
    )
    cell_at = (await role_db.execute(cell_query)).scalar_one()
    version_at = (await role_db.execute(version_query)).scalar_one()
    assert _utc(event.occurred_at) == _STAMP
    assert _utc(cell_at) == _STAMP
    assert _utc(version_at) == _STAMP


async def test_a_save_without_a_difference_writes_no_event_and_keeps_the_version(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    _, user = await admin(role_client, role_db)

    clock, changed = await _save_with_clock(role_db, user.id, initial_cells())

    assert changed is False
    assert clock.reads == 1
    assert await audit_count(role_db) == 0
    assert await stored_version(role_db) == 1
