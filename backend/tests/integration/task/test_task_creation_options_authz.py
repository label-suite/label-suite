"""``GET /api/v1/task-creation-options``: authorization and errors (spec task-creation
"建立選項端點依建立新任務那一格放行", "建立選項端點的其他錯誤").

The caller's system-role ``task.create`` cell is read on every request and decides alone:
``task.list.view`` and task roles play no part. No sign-in or a disabled account is ``401
AUTH_REQUIRED``; a closed or missing cell is ``403 PERMISSION_DENIED`` whose message names
no key or role; a failed matrix read is ``500 INTERNAL_ERROR``, never ``403``. Real login
and real matrix, changed through ``matrix_db``.
"""

from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.admin.models import AdminRolePermission
from tests.factories.accounts import add_user
from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.profile import assert_error, set_cell, set_user
from tests.support.task_list import Role, add_creator, sign_in, user_id_of

pytestmark = pytest.mark.integration

OPTIONS = "/api/v1/task-creation-options"
CREATE = "task.create"
DATA_KEYS = {"categories", "inputTypes", "autoInputGuess", "limits"}


def _assert_refused(response: httpx.Response) -> None:
    body = assert_error(response, 403, "PERMISSION_DENIED")
    assert body["success"] is False
    for word in (CREATE, "super_admin", "user", "Seeder", "admin"):
        assert word not in body["message"]


async def test_members_and_system_administrators_get_the_options(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 平台成員與系統管理員取得建立選項."""
    member = await sign_in(client, account_db, "a@example.com")
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    await add_user(account_db, email="seeder@example.com", role="super_admin", is_seeder=True)
    seeder = Browser(client)
    assert (await seeder.sign_in("seeder@example.com")).status_code == 201

    for browser in (member, admin, seeder):
        response = await browser.request("GET", OPTIONS)
        assert response.status_code == 200, response.text
        assert response.json()["success"] is True
        assert set(response.json()["data"]) == DATA_KEYS


async def test_a_closed_or_missing_create_cell_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 建立新任務那一格關掉時回無權限 (closed for members, missing for admins)."""
    member = await sign_in(client, account_db, "a@example.com")
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    await set_cell(matrix_db, "user", CREATE, False)
    async with matrix_db.begin() as conn:
        await conn.execute(
            delete(AdminRolePermission).where(
                AdminRolePermission.role_type == "system",
                AdminRolePermission.role_key == "super_admin",
                AdminRolePermission.permission_key == CREATE,
            )
        )

    for browser in (member, admin):
        for locale in ("en", "zh-TW"):
            _assert_refused(
                await browser.request("GET", OPTIONS, headers={"Accept-Language": locale})
            )


async def test_no_sign_in_or_a_disabled_account_is_unauthorized(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有登入時回需要登入 (no cookie, then a disabled account's cookie)."""
    assert_error(await client.get(OPTIONS), 401, "AUTH_REQUIRED")

    member = await sign_in(client, account_db, "a@example.com")
    await set_user(account_db, await user_id_of(account_db, "a@example.com"), is_active=False)

    assert_error(await member.request("GET", OPTIONS), 401, "AUTH_REQUIRED")


async def test_reopening_the_cell_lets_the_next_request_through(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 打開那一格後下一個請求就通過."""
    member = await sign_in(client, account_db, "a@example.com")
    await set_cell(matrix_db, "user", CREATE, False)
    _assert_refused(await member.request("GET", OPTIONS))

    await set_cell(matrix_db, "user", CREATE, True)

    assert (await member.request("GET", OPTIONS)).status_code == 200


async def test_the_list_cell_and_task_roles_play_no_part(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 檢視任務列表那一格與任務角色都不影響."""
    creator = await add_creator(account_db)
    task = await add_task(account_db, created_by=creator)
    annotator = await sign_in(client, account_db, "a@example.com", Role(task.id, "annotator"))
    plain = await sign_in(client, account_db, "b@example.com")
    await set_cell(matrix_db, "user", "task.list.view", False)

    with_role = await annotator.request("GET", OPTIONS)
    without_role = await plain.request("GET", OPTIONS)

    assert with_role.status_code == 200, with_role.text
    assert with_role.json()["data"] == without_role.json()["data"]


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
async def test_a_method_other_than_get_is_not_allowed(
    client: httpx.AsyncClient, account_db: AsyncSession, method: str
) -> None:
    """Scenario: 用 GET 以外的 method 呼叫."""
    member = await sign_in(client, account_db, "a@example.com")

    response = await member.request(method, OPTIONS, csrf=True)

    assert_error(response, 405, "METHOD_NOT_ALLOWED")


async def test_only_unsupported_languages_are_not_acceptable(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只接受不支援的語言."""
    member = await sign_in(client, account_db, "a@example.com")

    response = await member.request(
        "GET", OPTIONS, headers={"Accept-Language": "fr, en;q=0, zh-TW;q=0"}
    )

    assert_error(response, 406, "NOT_ACCEPTABLE")


async def test_a_failed_matrix_read_is_an_internal_error_not_a_refusal(
    app: FastAPI,
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 讀權限矩陣失敗."""
    member = await sign_in(client, account_db, "a@example.com")
    provider = app.state.permission_matrix_provider

    async def failing_lookup(*args: Any, **kwargs: Any) -> Any:
        raise OperationalError("SELECT matrix", {}, Exception("connection lost"))

    monkeypatch.setattr(provider, "lookup", failing_lookup)

    response = await member.request("GET", OPTIONS)

    body = assert_error(response, 500, "INTERNAL_ERROR")
    assert body["success"] is False
    assert "Traceback" not in response.text
    assert "matrix" not in response.text
