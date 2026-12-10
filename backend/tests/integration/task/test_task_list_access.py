"""``GET /api/v1/task-list-access`` (spec task-list "新增任務的入口依建立新任務那一格顯示";
api-contract §getTaskListAccess).

It reports only the caller's own ``task.create`` cell as ``canCreateTask``; a closed cell is
``false``, not a refusal. It is independent of the list, so the New Task button can be shown
truthfully when the list fails to load. Real login and real matrix through ``matrix_db``.
"""

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.profile import assert_error, set_cell
from tests.support.task_list import ACCESS, sign_in

pytestmark = pytest.mark.integration


async def test_the_access_report_follows_the_create_cell(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 新增任務入口的權限回報."""
    member = await sign_in(client, account_db, "a@example.com")

    opened = await member.request("GET", ACCESS)
    await set_cell(matrix_db, "user", "task.create", False)
    closed = await member.request("GET", ACCESS)

    for response in (opened, closed):
        assert response.status_code == 200, response.text
        assert response.headers["cache-control"] == "private, no-store"
    assert opened.json()["data"] == {"canCreateTask": True}
    assert closed.json()["data"] == {"canCreateTask": False}


async def test_a_member_without_the_create_cell_and_no_task_gets_false(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """[03-01-S74] (API half) No task and ``task.create`` closed: ``canCreateTask`` is false."""
    await set_cell(matrix_db, "user", "task.create", False)
    member = await sign_in(client, account_db, "a@example.com")

    response = await member.request("GET", ACCESS)

    assert response.json()["data"] == {"canCreateTask": False}
    listed = await member.request("GET", "/api/v1/tasks")
    assert listed.json()["data"]["total"] == 0


async def test_a_system_administrator_reports_its_own_cell(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    await set_cell(matrix_db, "user", "task.create", False)

    assert (await admin.request("GET", ACCESS)).json()["data"] == {"canCreateTask": True}


async def test_the_access_report_is_refused_when_the_list_cell_is_closed(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 那一格關掉時四個端點都被拒絕 (``getTaskListAccess``)."""
    member = await sign_in(client, account_db, "a@example.com")
    await set_cell(matrix_db, "user", "task.list.view", False)

    assert_error(await member.request("GET", ACCESS), 403, "PERMISSION_DENIED")
