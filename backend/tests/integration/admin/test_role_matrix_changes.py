"""Integration tests for ``GET /api/v1/role-matrix-changes`` (api-contract §listRoleMatrixChanges).

The change history lists only ``role_permission.updated`` records, newest first, with
the actor's current name, or only the deletion code once the actor was deleted. The name
comes from the account (``account_service.actor_names``), never from the record, so the
daily personal-data purge leaves the history as it was (design D7, D9).
"""

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, insert, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.core.audit_retention import AuditPersonalDataPurge
from app.core.worker_db import WorkerDatabase
from app.modules.account.models import User
from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.integration.admin.conftest import (
    CHANGES_PATH,
    MATRIX_PATH,
    UncheckedWriter,
    audit_count,
)
from tests.support.profile import assert_error
from tests.support.users import USERS_PATH, admin, member

pytestmark = pytest.mark.integration

T0 = datetime(2026, 11, 4, 1, 0, tzinfo=UTC)
ITEM_KEYS = {"id", "occurredAt", "action", "actor", "versionBefore", "versionAfter", "cells"}
CELL = {"role": "project_leader", "key": "annotation.review", "before": False, "after": True}


async def _record(db: AsyncSession, actor: User, version: int, at: datetime) -> int:
    entry = AuditEntry(
        action="role_permission.updated",
        target_type="role_permission_matrix",
        target_id="1",
        actor=AuditActor.user(actor.id, "super_admin"),
        before={"version": version},
        after={"version": version + 1},
        details={"cells": [CELL]},
    )
    event = AuditRecorder(clock=lambda: at).record(db, entry)
    assert event is not None
    await db.commit()
    return event.id


async def _page(browser: Any, **params: Any) -> dict[str, Any]:
    response = await browser.request("GET", CHANGES_PATH, params=params)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


@pytest.fixture
def worker_database(tmp_path: Path, role_db: AsyncSession) -> Iterator[WorkerDatabase]:
    """A worker database on the same test database, for running the daily purge."""
    database = WorkerDatabase(make_test_database_settings(tmp_path))
    try:
        yield database
    finally:
        database.dispose()


async def test_the_history_is_paged_newest_first(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, user = await admin(role_client, role_db)
    ids = [await _record(role_db, user, n + 1, T0 + timedelta(minutes=n)) for n in range(25)]

    first = await _page(browser)
    second = await _page(browser, offset=20)

    assert (first["total"], first["limit"], first["offset"], len(first["items"])) == (25, 20, 0, 20)
    assert len(second["items"]) == 5
    listed = [item["id"] for item in first["items"] + second["items"]]
    assert listed == [str(i) for i in reversed(ids)]
    times = [item["occurredAt"] for item in first["items"] + second["items"]]
    assert times == sorted(times, reverse=True)
    assert len(set(listed)) == 25


async def test_a_record_reads_back_with_the_actor_versions_and_cells(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, user = await admin(role_client, role_db, name="王小明")
    event_id = await _record(role_db, user, 3, T0)

    (item,) = (await _page(browser))["items"]

    assert item == {
        "id": str(event_id),
        "occurredAt": "2026-11-04T01:00:00.000Z",
        "action": "permissionUpdated",
        "actor": {"name": "王小明", "deletedCode": None},
        "versionBefore": 3,
        "versionAfter": 4,
        "cells": [
            {
                "roleKey": "project_leader",
                "permissionKey": "annotation.review",
                "before": False,
                "after": True,
            }
        ],
    }


async def test_a_deleted_actor_is_named_by_the_same_code_as_user_management(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await admin(role_client, role_db)
    gone = await add_user(
        role_db, email="gone@example.com", is_active=False, anonymized=True, deleted_code="7KQ2MX"
    )
    await _record(role_db, gone, 1, T0)

    (item,) = (await _page(browser))["items"]
    users = await browser.request("GET", USERS_PATH, params={"status": "deleted"})

    assert item["actor"] == {"name": None, "deletedCode": "7KQ2MX"}
    assert [u["deletedCode"] for u in users.json()["data"]["items"]] == ["7KQ2MX"]


async def test_a_record_carries_no_internal_field(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, user = await admin(role_client, role_db)
    await _record(role_db, user, 1, T0)

    response = await browser.request("GET", CHANGES_PATH)

    (item,) = response.json()["data"]["items"]
    assert set(item) == ITEM_KEYS
    assert set(item["actor"]) == {"name", "deletedCode"}
    for word in (str(user.id), "super_admin", "requestId", "request_id", "actorRole"):
        assert word not in response.text


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 101}, {"offset": -1}])
async def test_paging_out_of_range_is_422(
    role_client: httpx.AsyncClient, role_db: AsyncSession, params: dict[str, int]
) -> None:
    browser, _ = await admin(role_client, role_db)

    response = await browser.request("GET", CHANGES_PATH, params=params)

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_FAILED"


async def test_no_record_is_an_empty_page(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await admin(role_client, role_db)

    data = await _page(browser)

    assert (data["items"], data["total"]) == ([], 0)


async def test_other_audit_records_are_not_listed(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, user = await admin(role_client, role_db)
    other = AuditEntry(
        action="user.updated",
        target_type="user",
        target_id=str(user.id),
        actor=AuditActor.user(user.id, "super_admin"),
        before={"name": "A"},
        after={"name": "B"},
    )
    AuditRecorder().record(role_db, other)
    await role_db.commit()

    assert (await _page(browser))["total"] == 0


async def test_a_record_a_year_old_survives_the_daily_purge(
    role_client: httpx.AsyncClient, role_db: AsyncSession, worker_database: WorkerDatabase
) -> None:
    """[06-02-S59] A record written 366 days ago is still listed after the daily purge."""
    browser, user = await admin(role_client, role_db)
    now = datetime.now(UTC)
    await _record(role_db, user, 1, now - timedelta(days=366))
    before = (await _page(browser))["items"]

    with worker_database.session() as db:
        AuditPersonalDataPurge(db, clock=lambda: now).run()

    assert (await _page(browser))["items"] == before
    assert before[0]["cells"][0]["permissionKey"] == "annotation.review"


async def test_a_record_over_13_months_old_keeps_time_actor_and_cells(
    role_client: httpx.AsyncClient, role_db: AsyncSession, worker_database: WorkerDatabase
) -> None:
    # The API half of 06-02-S74; the drawer is its main layer (task 8.1). A due record
    # with personal data proves the purge did run.
    browser, user = await admin(role_client, role_db, name="王小明")
    now = datetime.now(UTC)
    await _record(role_db, user, 1, now - timedelta(days=400))
    personal = AuditEntry(
        action="user.updated",
        target_type="user",
        target_id=str(uuid.uuid4()),
        actor=AuditActor.user(user.id, "super_admin"),
        before={"name": "Old Name"},
        after={"name": "New Name"},
    )
    AuditRecorder(clock=lambda: now - timedelta(days=400)).record(role_db, personal)
    await role_db.commit()
    before = (await _page(browser))["items"]

    with worker_database.session() as db:
        outcome = AuditPersonalDataPurge(db, clock=lambda: now).run()

    assert outcome.cleared == 1
    (item,) = (await _page(browser))["items"]
    assert item == before[0]
    assert item["actor"] == {"name": "王小明", "deletedCode": None}


async def test_refused_matrix_reads_add_no_record(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter
) -> None:
    # The API half of 06-02-S09; the drawer is its main layer (task 8.1).
    await unchecked(
        insert(AdminRolePermission).values(
            role_type="system", role_key="user", permission_key="legacy.removed.view", allowed=True
        )
    )
    browser, _ = await admin(role_client, role_db)

    for _ in range(2):
        assert (await browser.request("GET", MATRIX_PATH)).status_code == 409

    assert (await _page(browser))["total"] == 0
    assert await audit_count(role_db) == 0


async def test_a_missing_version_row_refuses_the_history(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter
) -> None:
    # The GET /api/v1/role-matrix-changes half of "版本資料不存在時讀取也被拒絕".
    await unchecked(delete(AdminRolePermissionVersion))
    browser, _ = await admin(role_client, role_db)

    assert_error(await browser.request("GET", CHANGES_PATH), 403, "PERMISSION_DENIED")


async def test_a_broken_manage_cell_of_the_admin_refuses_the_history(
    role_client: httpx.AsyncClient, role_db: AsyncSession, unchecked: UncheckedWriter
) -> None:
    # The GET /api/v1/role-matrix-changes half of "讀取時『編輯並儲存』那一格壞掉也被拒絕".
    await unchecked(
        update(AdminRolePermission)
        .where(
            AdminRolePermission.role_type == "system",
            AdminRolePermission.role_key == "super_admin",
            AdminRolePermission.permission_key == "admin.role_settings.manage",
        )
        .values(allowed=False)
    )
    browser, _ = await admin(role_client, role_db)

    assert_error(await browser.request("GET", CHANGES_PATH), 403, "PERMISSION_DENIED")


async def test_without_signing_in_the_history_is_401(role_client: httpx.AsyncClient) -> None:
    assert_error(await role_client.get(CHANGES_PATH), 401, "AUTH_REQUIRED")


@pytest.mark.parametrize("email", ["member@example.com", "annotator@example.com"])
async def test_a_platform_member_or_annotator_reads_no_history(
    role_client: httpx.AsyncClient, role_db: AsyncSession, email: str
) -> None:
    """[答案隔離] Refused before anything is read; nothing about tasks or answers."""
    _, author = await admin(role_client, role_db)
    await _record(role_db, author, 1, T0)
    browser, _ = await member(role_client, role_db, email=email)

    response = await browser.request("GET", CHANGES_PATH)

    assert_error(response, 403, "PERMISSION_DENIED")
    for word in ("annotation.review", "permissionUpdated", "task", "answer", "gold"):
        assert word not in response.text
