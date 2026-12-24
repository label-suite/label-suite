"""Every task-list endpoint passes the ``task.list.view`` cell on every call (spec task-list
"四個端點每一次呼叫都要過檢視任務列表那一格"; api-contract §共用契約, clarification P6).

The cell is the caller's system-role one; a closed or missing cell refuses with ``403
PERMISSION_DENIED``, system administrators included, and before any parameter is
validated. No sign-in is ``401 AUTH_REQUIRED``. Real login and real matrix, changed through
``matrix_db``.
"""

import httpx
import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.admin.models import AdminRolePermission
from tests.factories.accounts import add_user
from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.profile import assert_error, set_cell
from tests.support.task_list import (
    ACCESS,
    CATALOG,
    LIST,
    Role,
    add_creator,
    delete_task,
    item_ids,
    list_tasks,
    sign_in,
    stored_task,
)

pytestmark = pytest.mark.integration

VIEW = "task.list.view"


async def test_closing_the_cell_refuses_the_list(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 那一格關掉時四個端點都被拒絕 (``listTasks``)."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, name="Closed list")
    member = await sign_in(client, account_db, "a@example.com", Role(t1.id, "project_leader"))
    await set_cell(matrix_db, "user", VIEW, False)

    response = await list_tasks(member)

    assert_error(response, 403, "PERMISSION_DENIED")
    assert "Closed list" not in response.text


async def test_who_may_not_list_is_not_told_that_the_order_is_invalid(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 沒有權限時先回 403."""
    member = await sign_in(client, account_db, "a@example.com")
    await set_cell(matrix_db, "user", VIEW, False)

    assert_error(await list_tasks(member, sort="status.asc"), 403, "PERMISSION_DENIED")
    assert_error(await list_tasks(Browser(client), sort="status.asc"), 401, "AUTH_REQUIRED")


async def test_a_missing_cell_refuses_the_list(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 那一格缺列時同樣被拒絕."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, name="Missing row")
    member = await sign_in(client, account_db, "a@example.com", Role(t1.id, "reviewer"))
    async with matrix_db.begin() as conn:
        await conn.execute(
            delete(AdminRolePermission).where(
                AdminRolePermission.role_type == "system",
                AdminRolePermission.role_key == "user",
                AdminRolePermission.permission_key == VIEW,
            )
        )

    response = await list_tasks(member)

    assert_error(response, 403, "PERMISSION_DENIED")
    assert "Missing row" not in response.text


async def test_system_administrators_are_refused_too(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 系統管理員的那一格關掉也被拒絕 (a system administrator and the Seeder admin)."""
    creator = await add_creator(account_db)
    await add_task(account_db, created_by=creator, name="Admin closed")
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    await add_user(account_db, email="seeder@example.com", role="super_admin", is_seeder=True)
    seeder = Browser(client)
    assert (await seeder.sign_in("seeder@example.com")).status_code == 201
    await set_cell(matrix_db, "super_admin", VIEW, False)

    for browser in (admin, seeder):
        response = await list_tasks(browser)
        assert_error(response, 403, "PERMISSION_DENIED")
        assert "Admin closed" not in response.text


async def test_invalid_parameters_still_get_forbidden_when_the_cell_is_closed(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 那一格關掉時無效參數也回 403 (``listTasks``)."""
    member = await sign_in(client, account_db, "a@example.com")
    await set_cell(matrix_db, "user", VIEW, False)

    response = await list_tasks(member, limit=0, outputType="unknown", status="archived")

    assert_error(response, 403, "PERMISSION_DENIED")


@pytest.mark.parametrize("path", [LIST, ACCESS, CATALOG])
async def test_reads_without_sign_in_are_unauthorized(client: httpx.AsyncClient, path: str) -> None:
    """Scenario: 沒有登入時四個端點都回 401 (the three reads)."""
    assert_error(await client.get(path), 401, "AUTH_REQUIRED")


async def test_a_delete_without_sign_in_is_unauthorized(client: httpx.AsyncClient) -> None:
    """Scenario: 沒有登入時四個端點都回 401 (``deleteTask``)."""
    response = await client.delete(f"{LIST}/00000000-0000-4000-8000-000000000000")

    assert_error(response, 401, "AUTH_REQUIRED")


async def test_closing_the_cell_refuses_the_delete(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 那一格關掉時四個端點都被拒絕 (``deleteTask``)."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator)
    member = await sign_in(client, account_db, "a@example.com", Role(t1.id, "project_leader"))
    await set_cell(matrix_db, "user", VIEW, False)

    assert_error(await delete_task(member, t1.id), 403, "PERMISSION_DENIED")
    assert (await stored_task(account_db, t1.id)).archived_at is None


@pytest.mark.parametrize("path", [ACCESS, CATALOG])
async def test_closing_the_cell_refuses_the_other_reads(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, path: str
) -> None:
    """Scenario: 那一格關掉時四個端點都被拒絕 (the access report and the catalog)."""
    member = await sign_in(client, account_db, "a@example.com")
    await set_cell(matrix_db, "user", VIEW, False)

    assert_error(await member.request("GET", path), 403, "PERMISSION_DENIED")


async def test_reopening_the_cell_lets_the_next_request_through(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 格打開後下一個請求就通過."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator)
    member = await sign_in(client, account_db, "a@example.com", Role(t1.id, "annotator"))
    await set_cell(matrix_db, "user", VIEW, False)
    assert_error(await list_tasks(member), 403, "PERMISSION_DENIED")

    await set_cell(matrix_db, "user", VIEW, True)

    assert item_ids(await list_tasks(member)) == [t1.id]
