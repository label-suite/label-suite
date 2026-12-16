"""Who ``GET /api/v1/tasks/{taskId}`` lets in (spec task-detail "沒有生效角色的人與不存在的任務
得到同一個找不到", "有角色但檢視任務詳情那一格不通過的人得到無權限", "讀取任務詳情的其他錯誤";
api-contract §getTask 錯誤).

Without an effective role in the task the answer is one ``404``, whatever the reason, so
the response never tells that the task exists. With a role whose ``task.detail.view``
cell does not pass for any of the caller's roles it is ``403``, naming no task, role or
key. A failed matrix read is ``500``, never a ``200`` with false booleans. Real login,
real ``require_permission`` and the real matrix, changed through ``matrix_db``.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI, Request
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.db import get_db
from app.core.permissions import TaskRole
from app.modules.task.models import MembershipStatus
from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in

pytestmark = pytest.mark.integration

NAME = "客服對話意圖標記"
VIEW = "task.detail.view"
EDIT = "task.detail.edit"


def _path(task_id: uuid.UUID | str) -> str:
    return f"/api/v1/tasks/{task_id}"


async def _read(browser: Browser | httpx.AsyncClient, task_id: uuid.UUID | str) -> httpx.Response:
    if isinstance(browser, Browser):
        return await browser.request("GET", _path(task_id))
    return await browser.get(_path(task_id))


async def _tasks(db: AsyncSession) -> tuple[uuid.UUID, uuid.UUID, uuid.UUID]:
    """Return an open task, a second open task and an archived task."""
    creator = await add_creator(db)
    t = await add_task(db, created_by=creator, name=NAME)
    other = await add_task(db, created_by=creator, name="Other task")
    archived = await add_task(db, created_by=creator, name="Archived task", archived_by=creator)
    return t.id, other.id, archived.id


def _comparable(response: httpx.Response) -> dict[str, Any]:
    body: dict[str, Any] = response.json()
    return {key: value for key, value in body.items() if key not in {"traceId", "timestamp"}}


async def test_every_caller_without_an_effective_role_gets_one_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenarios: 沒有任務角色的系統管理員進不來; 已停用、邀請中與已移除的成員都看到找不到;
    已封存與格式不對的任務編號."""
    t, _, archived = await _tasks(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(t, "project_leader"))
    outsider = await sign_in(client, account_db, "o@example.com")
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    lapsed: list[Browser] = []
    status: MembershipStatus
    for index, status in enumerate(("disabled", "invited", "removed")):
        lapsed.append(
            await sign_in(
                client, account_db, f"l{index}@example.com", Role(t, "project_leader", status)
            )
        )
    archived_leader = await sign_in(
        client, account_db, "z@example.com", Role(archived, "project_leader")
    )

    responses = [
        await _read(leader, uuid.uuid4()),
        await _read(archived_leader, archived),
        await _read(leader, "not-a-uuid"),
        await _read(outsider, t),
        *[await _read(browser, t) for browser in lapsed],
        await _read(admin, t),
    ]

    for response in responses:
        assert_status(response, 404, "NOT_FOUND")
        assert NAME not in response.text
    assert all(_comparable(r) == _comparable(responses[0]) for r in responses)
    assert (await _read(admin, uuid.uuid4())).status_code == 404


async def test_a_role_in_one_task_does_not_open_another(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 授權要過資源條件."""
    t, other, _ = await _tasks(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(t, "project_leader"))

    response = await _read(leader, other)

    assert_status(response, 404, "NOT_FOUND")
    assert "Other task" not in response.text


def _assert_bare_refusal(response: httpx.Response) -> dict[str, Any]:
    assert_status(response, 403, "PERMISSION_DENIED")
    for word in (NAME, "annotator", "reviewer", "project_leader", VIEW):
        assert word not in response.text
    return _comparable(response)


async def test_an_annotator_is_refused_whatever_the_stored_cell_says(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenarios: 標記員被帶回任務列表; 存檔被改壞時授權仍把上限外的格當關."""
    t, _, _ = await _tasks(account_db)
    annotator = await sign_in(client, account_db, "n@example.com", Role(t, "annotator"))

    stored_off = _assert_bare_refusal(await _read(annotator, t))
    await set_task_cell(matrix_db, "annotator", VIEW, True)
    stored_on = _assert_bare_refusal(await _read(annotator, t))

    assert stored_on == stored_off


async def test_a_reviewer_whose_cell_is_closed_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 審核員那一格被關掉."""
    t, _, _ = await _tasks(account_db)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(t, "reviewer"))
    await set_task_cell(matrix_db, "reviewer", VIEW, False)

    _assert_bare_refusal(await _read(reviewer, t))


async def test_the_reviewer_cell_lets_in_a_leader_whose_own_cell_is_closed(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 任務頁面取聯集."""
    t, _, _ = await _tasks(account_db)
    roles: tuple[TaskRole, ...] = ("project_leader", "reviewer")
    both = await sign_in(client, account_db, "b@example.com", *(Role(t, r) for r in roles))
    await set_task_cell(matrix_db, "project_leader", VIEW, False)

    response = await _read(both, t)

    assert response.status_code == 200, response.text
    assert response.json()["data"]["viewer"]["roles"] == ["project_leader", "reviewer"]


async def test_a_caller_without_a_session_must_sign_in(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 沒有登入時讀取任務詳情."""
    t, _, _ = await _tasks(account_db)

    response = await _read(client, t)

    assert_status(response, 401, "AUTH_REQUIRED")
    assert NAME not in response.text


class EditCellReadFails:
    """A request session whose read of the ``task.detail.edit`` cells fails.

    Signing in, the three authorization steps and the task read all go through the same
    ``get_db`` session, so only the statement whose bound values name ``task.detail.edit``
    fails, the way a lost connection would fail it.
    """

    def __init__(self, inner: AsyncSession) -> None:
        self._inner = inner
        self.failed = 0

    async def execute(self, statement: Any, *args: Any, **kwargs: Any) -> Any:
        bound = getattr(statement, "compile", None)
        if bound is not None and EDIT in bound().params.values():
            self.failed += 1
            raise OperationalError(str(statement), {}, Exception("connection lost"))
        return await self._inner.execute(statement, *args, **kwargs)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)


async def test_a_failed_cell_read_is_a_server_error_not_a_false_boolean(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 讀矩陣失敗時不回假的否."""
    t, _, _ = await _tasks(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(t, "project_leader"))
    sessions: list[EditCellReadFails] = []

    async def failing_db(request: Request) -> AsyncIterator[Any]:
        async with request.app.state.sessionmaker() as session:
            sessions.append(EditCellReadFails(session))
            yield sessions[-1]

    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design decision 13
    app.dependency_overrides[get_db] = failing_db
    try:
        response = await _read(leader, t)
    finally:
        # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design decision 13
        app.dependency_overrides.pop(get_db)

    assert [session.failed for session in sessions] == [1]
    assert_status(response, 500, "INTERNAL_ERROR")
    for word in (NAME, str(t), "Traceback", EDIT):
        assert word not in response.text
