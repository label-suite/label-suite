"""Who the three task-settings reads let in (spec task-settings "設定端點依授權四段擋下並以統一的
錯誤回應", "標記員從設定端點取不到任何設定或答案"; api-contract §getTaskSettingsDetail 錯誤,
§getTaskSettingsOptions 錯誤, §getTaskGuidelineAttachment 錯誤).

Without an effective role in the task the answer is one ``404``, whatever the reason; with
a role whose ``task.detail.view`` cell does not pass it is ``403`` naming no task, role or
key; a failed matrix read is ``500``. Real login, real ``require_permission`` and the real
matrix, changed through ``matrix_db``.
"""

import uuid
from collections.abc import AsyncIterator, Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI, Request
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.db import get_db
from app.modules.task.models import MembershipStatus
from tests.factories.tasks import add_task
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.task_settings import attachment_path, create_task, detail_path, options_path

pytestmark = pytest.mark.integration

VIEW = "task.detail.view"
NAME = "Sentiment review"


def _attachment(task_id: uuid.UUID | str) -> str:
    return attachment_path(task_id, 1, "annotator", 0)


READS: list[Callable[[uuid.UUID | str], str]] = [detail_path, options_path, _attachment]


def _comparable(response: httpx.Response) -> dict[str, Any]:
    body: dict[str, Any] = response.json()
    return {key: value for key, value in body.items() if key not in {"traceId", "timestamp"}}


@pytest.mark.parametrize("path", READS)
async def test_a_caller_without_a_session_must_sign_in(
    client: httpx.AsyncClient, account_db: AsyncSession, path: Callable[[uuid.UUID], str]
) -> None:
    """Scenario: 沒有登入時讀取任務設定."""
    _, task_id = await create_task(client, account_db)

    response = await client.get(path(task_id))

    assert_status(response, 401, "AUTH_REQUIRED")
    assert NAME not in response.text


@pytest.mark.parametrize("path", READS)
async def test_every_caller_without_an_effective_role_gets_one_not_found(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    path: Callable[[uuid.UUID | str], str],
) -> None:
    """Scenario: 沒有生效角色的人與不存在的任務得到同一個找不到."""
    leader, task_id = await create_task(client, account_db)
    creator = await add_creator(account_db)
    archived = await add_task(account_db, created_by=creator, archived_by=creator)
    archived_leader = await sign_in(
        client, account_db, "z@example.com", Role(archived.id, "project_leader")
    )
    outsider = await sign_in(client, account_db, "o@example.com")
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    lapsed = []
    status: MembershipStatus
    for index, status in enumerate(("disabled", "invited", "removed")):
        lapsed.append(
            await sign_in(
                client, account_db, f"l{index}@example.com", Role(task_id, "project_leader", status)
            )
        )

    responses = [
        await leader.request("GET", path(uuid.uuid4())),
        await archived_leader.request("GET", path(archived.id)),
        await leader.request("GET", path("not-a-uuid")),
        await outsider.request("GET", path(task_id)),
        *[await browser.request("GET", path(task_id)) for browser in lapsed],
        await admin.request("GET", path(task_id)),
    ]

    for response in responses:
        assert_status(response, 404, "NOT_FOUND")
        assert NAME not in response.text
    assert all(_comparable(r) == _comparable(responses[0]) for r in responses)


def _assert_bare_refusal(response: httpx.Response) -> dict[str, Any]:
    assert_status(response, 403, "PERMISSION_DENIED")
    for word in (NAME, "annotator", "reviewer", "project_leader", VIEW):
        assert word not in response.text
    return _comparable(response)


@pytest.mark.parametrize("path", READS)
async def test_an_annotator_is_refused_whatever_the_stored_cell_says(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    path: Callable[[uuid.UUID], str],
) -> None:
    """Scenario: 矩陣把標記員那一格存成開仍被擋 (the reads)."""
    _, task_id = await create_task(client, account_db)
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))

    stored_off = _assert_bare_refusal(await annotator.request("GET", path(task_id)))
    await set_task_cell(matrix_db, "annotator", VIEW, True)
    stored_on = _assert_bare_refusal(await annotator.request("GET", path(task_id)))

    assert stored_on == stored_off


@pytest.mark.parametrize("path", READS)
async def test_a_reviewer_whose_cell_is_closed_is_refused(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    path: Callable[[uuid.UUID], str],
) -> None:
    _, task_id = await create_task(client, account_db)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))
    await set_task_cell(matrix_db, "reviewer", VIEW, False)

    _assert_bare_refusal(await reviewer.request("GET", path(task_id)))


class ViewCellReadFails:
    """A request session whose read of the ``task.detail.view`` cells fails."""

    def __init__(self, inner: AsyncSession) -> None:
        self._inner = inner
        self.failed = 0

    async def execute(self, statement: Any, *args: Any, **kwargs: Any) -> Any:
        bound = getattr(statement, "compile", None)
        if bound is not None and VIEW in bound().params.values():
            self.failed += 1
            raise OperationalError(str(statement), {}, Exception("connection lost"))
        return await self._inner.execute(statement, *args, **kwargs)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)


@pytest.mark.parametrize("path", READS)
async def test_a_failed_cell_read_is_a_server_error(
    app: FastAPI,
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    path: Callable[[uuid.UUID], str],
) -> None:
    leader, task_id = await create_task(client, account_db)

    async def failing_db(request: Request) -> AsyncIterator[Any]:
        async with request.app.state.sessionmaker() as session:
            yield ViewCellReadFails(session)

    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design decision 13
    app.dependency_overrides[get_db] = failing_db
    try:
        response = await leader.request("GET", path(task_id))
    finally:
        # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design decision 13
        app.dependency_overrides.pop(get_db)

    assert_status(response, 500, "INTERNAL_ERROR")
    for word in (NAME, str(task_id), "Traceback", VIEW):
        assert word not in response.text
