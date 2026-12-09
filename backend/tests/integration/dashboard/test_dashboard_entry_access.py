"""Integration tests for ``GET /api/v1/dashboard-entry-access``.

See api-contract §getDashboardEntryAccess.

Real routes, real authentication and the real permission matrix on the test database;
``matrix_db`` switches a cell the way an administrator would. The endpoint reports only the
caller's own ``task.create`` and ``task.list.view`` cells as two booleans; a closed or
missing cell is ``false``, never a refusal. These are the backend half of spec 02-01
(``02-01-S91`` to ``S94`` are labelled on the frontend tests that render the cards).
"""

from typing import Any

import httpx
import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.admin.models import AdminRolePermission
from tests.support.browser import Browser
from tests.support.profile import assert_error, signed_in, turn_off

pytestmark = pytest.mark.integration

PATH = "/api/v1/dashboard-entry-access"
FORBIDDEN_WORDS = (
    "answer",
    "ground",
    "truth",
    "test_set",
    "testset",
    "taskId",
    "role",
    "version",
    "task.create",
    "task.list.view",
    "dashboard.view",
)


async def _read(browser: Browser, **params: str) -> httpx.Response:
    return await browser.request("GET", PATH, params=params)


async def test_the_initial_matrix_reports_both_cells_open_and_is_not_cached(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(client, account_db)

    response = await _read(browser)

    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "private, no-store"
    assert response.json()["data"] == {"canCreateTask": True, "canViewTaskList": True}


@pytest.mark.parametrize(
    ("closed", "expected"),
    [
        ("task.list.view", {"canCreateTask": True, "canViewTaskList": False}),
        ("task.create", {"canCreateTask": False, "canViewTaskList": True}),
    ],
)
async def test_a_closed_cell_reads_false_and_is_not_refused(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    closed: str,
    expected: dict[str, bool],
) -> None:
    browser, _ = await signed_in(client, account_db)
    await turn_off(matrix_db, "user", closed)

    response = await _read(browser)

    assert response.status_code == 200
    assert response.json()["data"] == expected


async def test_a_missing_cell_row_reads_false_and_is_not_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    browser, _ = await signed_in(client, account_db)
    async with matrix_db.begin() as conn:
        await conn.execute(
            delete(AdminRolePermission).where(
                AdminRolePermission.role_type == "system",
                AdminRolePermission.role_key == "user",
                AdminRolePermission.permission_key == "task.create",
            )
        )

    response = await _read(browser)

    assert response.status_code == 200
    assert response.json()["data"] == {"canCreateTask": False, "canViewTaskList": True}


async def test_both_admin_kinds_read_their_own_column_and_the_member_is_unaffected(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    await turn_off(matrix_db, "super_admin", "task.create")
    seen: dict[str, Any] = {}
    for label, email, role, is_seeder in (
        ("admin", "admin@example.org", "super_admin", False),
        ("seeder", "seeder@example.org", "super_admin", True),
        ("member", "member@example.org", "user", False),
    ):
        browser, _ = await signed_in(
            client, account_db, email=email, role=role, is_seeder=is_seeder
        )
        response = await _read(browser)
        assert response.status_code == 200
        seen[label] = response.json()["data"]

    assert seen == {
        "admin": {"canCreateTask": False, "canViewTaskList": True},
        "seeder": {"canCreateTask": False, "canViewTaskList": True},
        "member": {"canCreateTask": True, "canViewTaskList": True},
    }


async def test_without_a_session_the_endpoint_is_refused(client: httpx.AsyncClient) -> None:
    assert_error(await client.get(PATH), 401, "AUTH_REQUIRED")


async def test_query_parameters_are_ignored_and_the_response_names_nothing_else(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """A task id or a role in the query changes nothing; no key, role, version or answer leaks."""
    browser, user = await signed_in(client, account_db)
    await turn_off(matrix_db, "user", "task.list.view")
    task_id = "33333333-3333-4333-8333-333333333333"

    plain = await _read(browser)
    pushed = await _read(browser, taskId=task_id, role="super_admin")

    assert pushed.status_code == 200
    assert pushed.json()["data"] == plain.json()["data"]
    assert set(pushed.json()["data"]) == {"canCreateTask", "canViewTaskList"}
    for word in (*FORBIDDEN_WORDS, task_id, str(user.id)):
        assert word.lower() not in pushed.text.lower(), word
