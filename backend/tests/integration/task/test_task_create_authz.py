"""``POST /api/v1/tasks``: authorization and the account check (spec task-creation "建立任務
依新增任務那一格放行且每個請求重看", "另一個分頁換了帳號時建立被擋下"; api-contract §createTask).

Real login, real matrix and the real CSRF middleware. The ``task.create`` cell of the
caller's system role is read on every request, replays included, before the body is
read; task roles and ``task.list.view`` play no part. The optional
``X-Expected-Account-Id`` is checked right after the cell and before the
``Idempotency-Key``, so the order is 401, 403 ``PERMISSION_DENIED``, 403
``TASK_CREATE_ACCOUNT_MISMATCH``, 422. Every refusal writes nothing: no row in the five
creation tables and no file in the upload storage.
"""

import uuid
from pathlib import Path

import httpx
import pytest
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.admin.models import AdminRolePermission
from app.modules.task.models import TaskMembership
from tests.factories.accounts import add_user
from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.profile import assert_error, set_cell, set_user
from tests.support.task_create import (
    PDF,
    assert_nothing_written,
    row_counts,
    send_create,
)
from tests.support.task_list import Role, add_creator, sign_in, user_id_of

pytestmark = pytest.mark.integration

CREATE_CELL = "task.create"
MISMATCH = "TASK_CREATE_ACCOUNT_MISMATCH"
EXPECTED = "X-Expected-Account-Id"


def _created(response: httpx.Response) -> uuid.UUID:
    assert response.status_code == 201, response.text
    body = response.json()
    assert (body["success"], body["code"]) == (True, "OK")
    assert set(body["data"]) == {"taskId", "datasetRecordCount"}
    task_id = uuid.UUID(body["data"]["taskId"])
    assert response.headers["location"] == f"/api/v1/tasks/{task_id}"
    return task_id


def _refused(response: httpx.Response, status: int, code: str) -> None:
    body = assert_error(response, status, code)
    assert body["data"] is None
    for word in (CREATE_CELL, "super_admin", "Seeder"):
        assert word not in body["message"]


async def test_members_and_system_administrators_create_tasks(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 平台成員與系統管理員建立任務."""
    member = await sign_in(client, account_db, "a@example.com")
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    await add_user(account_db, email="seeder@example.com", role="super_admin", is_seeder=True)
    seeder = Browser(client)
    assert (await seeder.sign_in("seeder@example.com")).status_code == 201

    created = [_created(await send_create(browser)) for browser in (member, admin, seeder)]

    assert len(set(created)) == 3
    assert (await row_counts(account_db))["task"] == 3


async def test_a_revoked_cell_refuses_the_replay_too(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """[03-02-S201] Scenario: 權限被收回時重送也擋下."""
    member = await sign_in(client, account_db, "a@example.com")
    key = str(uuid.uuid4())
    task_id = _created(await send_create(member, key=key))
    before = await row_counts(account_db)
    await set_cell(matrix_db, "user", CREATE_CELL, False)

    response = await send_create(member, key=key)

    _refused(response, 403, "PERMISSION_DENIED")
    assert str(task_id) not in response.text
    assert await row_counts(account_db) == before


async def test_a_closed_or_missing_cell_does_not_read_the_request(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    tmp_path: Path,
) -> None:
    """Scenario: 新增任務那一格關掉時不看請求內容."""
    member = await sign_in(client, account_db, "a@example.com")
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    await set_cell(matrix_db, "user", CREATE_CELL, False)
    async with matrix_db.begin() as conn:
        await conn.execute(
            delete(AdminRolePermission).where(
                AdminRolePermission.role_type == "system",
                AdminRolePermission.role_key == "super_admin",
                AdminRolePermission.permission_key == CREATE_CELL,
            )
        )

    for locale in ("en", "zh-TW"):
        _refused(
            await send_create(
                member, "not json", omit_key=True, headers={"Accept-Language": locale}
            ),
            403,
            "PERMISSION_DENIED",
        )
    _refused(
        await send_create(admin, files=[("annotatorAttachments", "guide.pdf", PDF)]),
        403,
        "PERMISSION_DENIED",
    )
    await assert_nothing_written(account_db, tmp_path / "uploads")


async def test_no_sign_in_or_a_disabled_account_is_unauthorized(
    client: httpx.AsyncClient, account_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 沒有登入時回需要登入."""
    assert_error(await send_create(Browser(client)), 401, "AUTH_REQUIRED")
    member = await sign_in(client, account_db, "a@example.com")
    await set_user(account_db, await user_id_of(account_db, "a@example.com"), is_active=False)

    assert_error(await send_create(member), 401, "AUTH_REQUIRED")
    await assert_nothing_written(account_db, tmp_path / "uploads")


async def test_a_request_without_the_csrf_token_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 驗不過 CSRF 時擋下."""
    member = await sign_in(client, account_db, "a@example.com")

    response = await send_create(
        member, files=[("annotatorAttachments", "guide.pdf", PDF)], csrf=False
    )

    assert_error(response, 403, "CSRF_FAILED")
    await assert_nothing_written(account_db, tmp_path / "uploads")


async def test_task_roles_and_the_list_cell_play_no_part(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 任務角色與檢視任務列表那一格不影響建立."""
    creator = await add_creator(account_db)
    other = await add_task(account_db, created_by=creator)
    member = await sign_in(client, account_db, "a@example.com", Role(other.id, "annotator"))
    await set_cell(matrix_db, "user", "task.list.view", False)

    task_id = _created(await send_create(member))

    memberships = (
        await account_db.scalars(select(TaskMembership).where(TaskMembership.task_id == task_id))
    ).all()
    member_id = await user_id_of(account_db, "a@example.com")
    assert [(m.user_id, m.task_role, m.membership_status) for m in memberships] == [
        (member_id, "project_leader", "active")
    ]


async def test_another_account_in_another_tab_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 另一個分頁換了帳號後建立任務被擋下."""
    await sign_in(client, account_db, "a@example.com")
    first = await user_id_of(account_db, "a@example.com")
    switched = await sign_in(client, account_db, "b@example.com")

    response = await send_create(
        switched,
        files=[("annotatorAttachments", "guide.pdf", PDF)],
        headers={EXPECTED: str(first)},
    )

    _refused(response, 403, MISMATCH)
    await assert_nothing_written(account_db, tmp_path / "uploads")


async def test_the_same_or_no_expected_account_creates(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 預期帳號相同或沒帶時照常建立."""
    member = await sign_in(client, account_db, "a@example.com")
    own = await user_id_of(account_db, "a@example.com")

    _created(await send_create(member, headers={EXPECTED: str(own)}))
    _created(await send_create(member))


async def test_an_expected_account_that_is_not_a_uuid_is_invalid(
    client: httpx.AsyncClient, account_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 預期帳號不是 UUID."""
    member = await sign_in(client, account_db, "a@example.com")

    response = await send_create(member, headers={EXPECTED: "not-a-uuid"})

    body = assert_error(response, 422, "VALIDATION_FAILED")
    assert [(e["location"], e["field"]) for e in body["errors"]] == [("header", EXPECTED)]
    await assert_nothing_written(account_db, tmp_path / "uploads")


async def test_the_create_cell_comes_before_the_account_check(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 新增任務那一格先於帳號核對."""
    await sign_in(client, account_db, "a@example.com")
    first = await user_id_of(account_db, "a@example.com")
    switched = await sign_in(client, account_db, "b@example.com")
    await set_cell(matrix_db, "user", CREATE_CELL, False)

    response = await send_create(switched, headers={EXPECTED: str(first)})

    _refused(response, 403, "PERMISSION_DENIED")


async def test_the_account_check_comes_before_the_idempotency_key(
    client: httpx.AsyncClient, account_db: AsyncSession, tmp_path: Path
) -> None:
    """A mismatched account without an ``Idempotency-Key`` is 403, not 422 (design D1)."""
    await sign_in(client, account_db, "a@example.com")
    first = await user_id_of(account_db, "a@example.com")
    switched = await sign_in(client, account_db, "b@example.com")

    response = await send_create(
        switched, "not json", omit_key=True, headers={EXPECTED: str(first)}
    )

    _refused(response, 403, MISMATCH)
    await assert_nothing_written(account_db, tmp_path / "uploads")
