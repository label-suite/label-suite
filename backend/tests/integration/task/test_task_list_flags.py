"""The two per-row booleans of ``GET /api/v1/tasks`` (spec task-list "每列以兩個布林描述呼叫者
自己能不能刪除與看詳情"; design 決策 1).

``canDelete`` is "a draft, and the caller is a system administrator or an effective project
leader of the task", whatever the delete cell says. ``canViewDetail`` is the task-layer
``task.detail.view`` decision for the caller's effective roles, read once per page through
``TaskRoleReader.active_roles_by_task`` and ``Authorizer.task_cells``. A failed matrix read
fails the whole request instead of turning every row false. Real login and real matrix,
changed through ``matrix_db``.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.authz import Authorizer
from tests.factories.tasks import add_task
from tests.support.task_list import (
    Role,
    add_creator,
    item,
    item_ids,
    list_tasks,
    set_task_cell,
    sign_in,
)

pytestmark = pytest.mark.integration


def _flags(response: httpx.Response, task_id: Any) -> tuple[bool, bool]:
    row = item(response, task_id)
    return row["canDelete"], row["canViewDetail"]


async def test_a_project_leader_and_a_reviewer_get_their_flags(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 專案負責人與審核員的兩個布林."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, status="draft")
    t2 = await add_task(account_db, created_by=creator, status="dry_run_in_progress")
    t3 = await add_task(account_db, created_by=creator, status="draft")
    member = await sign_in(
        client,
        account_db,
        "a@example.com",
        Role(t1.id, "project_leader"),
        Role(t2.id, "project_leader"),
        Role(t3.id, "reviewer"),
    )

    response = await list_tasks(member)

    assert _flags(response, t1.id) == (True, True)
    assert _flags(response, t2.id) == (False, True)
    assert _flags(response, t3.id) == (False, True)


async def test_an_annotator_can_neither_view_nor_delete(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 標記員看不了詳情也不能刪 (the cell stored on is outside the PRD ceiling)."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, status="draft")
    await set_task_cell(matrix_db, "annotator", "task.detail.view", True)
    annotator = await sign_in(client, account_db, "b@example.com", Role(t1.id, "annotator"))

    assert _flags(await list_tasks(annotator), t1.id) == (False, False)


async def test_an_administrator_without_a_task_role_can_delete_but_not_view(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 沒有任務角色的系統管理員可以刪但看不了詳情."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, status="draft")
    t2 = await add_task(account_db, created_by=creator, status="official_run_in_progress")
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")

    response = await list_tasks(admin)

    assert _flags(response, t1.id) == (True, False)
    assert _flags(response, t2.id) == (False, False)


async def test_an_administrator_with_a_task_role_gets_its_detail_flag(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, status="completed")
    admin = await sign_in(
        client,
        account_db,
        "admin@example.com",
        Role(t1.id, "reviewer"),
        system_role="super_admin",
    )

    assert _flags(await list_tasks(admin), t1.id) == (False, True)


async def test_closing_the_detail_cell_turns_view_off_without_refusing(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 檢視任務詳情那一格關掉時看不了詳情."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, status="dry_run_in_progress")
    leader = await sign_in(client, account_db, "a@example.com", Role(t1.id, "project_leader"))
    await set_task_cell(matrix_db, "project_leader", "task.detail.view", False)

    response = await list_tasks(leader)

    assert item_ids(response) == [t1.id]
    assert _flags(response, t1.id) == (False, False)


async def test_delete_is_not_granted_through_another_permission(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """[03-01-S41] (API half) A reviewer with the delete cell on still gets ``canDelete`` false."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, status="draft")
    await set_task_cell(matrix_db, "reviewer", "task.delete", True)
    reviewer = await sign_in(client, account_db, "c@example.com", Role(t1.id, "reviewer"))

    assert _flags(await list_tasks(reviewer), t1.id) == (False, True)


async def test_a_failed_matrix_read_fails_the_list_with_the_error_envelope(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 讀矩陣失敗時列表回錯誤外層 (``500``; core maps no driver error to ``503``)."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, name="Hidden on failure")
    leader = await sign_in(client, account_db, "a@example.com", Role(t1.id, "project_leader"))

    async def unreachable(self: Authorizer, key: object, db: object) -> object:
        raise OperationalError("SELECT allowed", {}, Exception("connection refused"))

    monkeypatch.setattr(Authorizer, "task_cells", unreachable)
    response = await list_tasks(leader)

    body = response.json()
    assert response.status_code == 500
    assert (body["success"], body["code"], body["data"]) == (False, "INTERNAL_ERROR", None)
    assert "Hidden on failure" not in response.text
    assert "Traceback" not in response.text
    assert str(t1.id) not in response.text
