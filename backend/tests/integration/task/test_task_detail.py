"""``GET /api/v1/tasks/{taskId}`` answers a granted caller (spec task-detail "讀取任務詳情只回
任務的識別、狀態、回合與呼叫者自己的權限"; api-contract §getTask).

Real login, real ``require_permission`` with ``TaskRoleReader`` and the initial matrix.
The ``200`` body is the allowlist only, the same field set for a project leader and a
reviewer; the success envelope is the fixed English one and the response is never stored
by an HTTP cache. Undeclared query parameters are ignored and a method other than ``GET``
and ``DELETE`` is ``405``.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.statuses import TaskStatus
from tests.factories.tasks import add_task
from tests.support.bound_dataset import bind_dataset
from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_create import form_parts, payload, send_create
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.task_settings import set_status
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

NAME = "客服對話意圖標記"
DATA_FIELDS = {
    "id",
    "name",
    "status",
    "annotationStage",
    "currentRoundNo",
    "totalItemCount",
    "viewer",
}
VIEWER_FIELDS = {
    "roles",
    "canEditSettings",
    "canManageMembers",
    "canManageLifecycle",
    "canViewDataset",
    "canReplaceDataset",
}


def detail_path(task_id: uuid.UUID | str) -> str:
    """Return the task detail path of ``task_id``."""
    return f"/api/v1/tasks/{task_id}"


async def _task(db: AsyncSession, status: TaskStatus = "draft") -> uuid.UUID:
    creator = await add_creator(db)
    return (await add_task(db, created_by=creator, name=NAME, status=status)).id


async def _read(browser: Browser, task_id: uuid.UUID, **kwargs: Any) -> httpx.Response:
    return await browser.request("GET", detail_path(task_id), **kwargs)


def _data(response: httpx.Response) -> dict[str, Any]:
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def test_a_project_leader_reads_a_draft(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 專案負責人看得到六個分頁 (the response)."""
    task_id = await _task(account_db)
    await bind_dataset(account_db, task_id, rows=1_198)
    leader = await sign_in(client, account_db, "a@example.com", Role(task_id, "project_leader"))

    response = await _read(leader, task_id, headers={"Accept-Language": "zh-TW"})

    assert _data(response) == {
        "id": str(task_id),
        "name": NAME,
        "status": "draft",
        "annotationStage": None,
        "currentRoundNo": None,
        "totalItemCount": 1_198,
        "viewer": {
            "roles": ["project_leader"],
            "canEditSettings": True,
            "canManageMembers": True,
            "canManageLifecycle": True,
            "canViewDataset": True,
            "canReplaceDataset": True,
        },
    }
    body = response.json()
    assert (body["success"], body["code"], body["message"]) == (True, "OK", "Success")
    assert response.headers["Cache-Control"] == "private, no-store"
    assert response.headers["Content-Language"] == "en"
    assert "Accept-Language" not in response.headers.get("Vary", "")


async def test_a_declared_count_is_not_the_total(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有資料集時總筆數是空值."""
    leader = await sign_in(client, account_db, "a@example.com")
    created = await send_create(leader, parts=form_parts(payload(datasetRecordCount=100)))
    task_id = uuid.UUID(created.json()["data"]["taskId"])

    assert _data(await _read(leader, task_id))["totalItemCount"] is None


async def test_a_reviewer_gets_the_same_fields_and_no_action(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 審核員看不到成員管理 (the response)."""
    task_id = await _task(account_db, "waiting_iaa_confirmation")
    for _ in range(2):
        await add_trial_round(account_db, task_id, ended=True)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    data = _data(await _read(reviewer, task_id))

    assert set(data) == DATA_FIELDS
    assert set(data["viewer"]) == VIEWER_FIELDS
    assert (data["status"], data["annotationStage"]) == ("waiting_iaa_confirmation", "dry_run")
    assert data["currentRoundNo"] == 2
    assert data["viewer"] == {
        "roles": ["reviewer"],
        "canEditSettings": False,
        "canManageMembers": False,
        "canManageLifecycle": False,
        "canViewDataset": False,
        "canReplaceDataset": False,
    }


async def test_a_leader_who_also_reviews_gets_the_union(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 同一人有多個角色取聯集 (the response)."""
    task_id = await _task(account_db, "official_run_in_progress")
    both = await sign_in(
        client,
        account_db,
        "b@example.com",
        Role(task_id, "reviewer"),
        Role(task_id, "project_leader"),
    )

    data = _data(await _read(both, task_id))

    assert data["annotationStage"] == "official_run"
    assert data["viewer"]["roles"] == ["project_leader", "reviewer"]
    assert (data["viewer"]["canEditSettings"], data["viewer"]["canManageMembers"]) == (True, True)
    assert data["viewer"]["canManageLifecycle"] is True


@pytest.mark.parametrize(
    ("cell", "expected"),
    [
        ("dataset.ingestion.create", (True, False)),
        ("dataset.ingestion.view", (False, False)),
        ("task.detail.edit", (False, False)),
    ],
)
async def test_what_the_caller_may_do_with_the_dataset(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    cell: str,
    expected: tuple[bool, bool],
) -> None:
    """Scenario: 資料集的兩個布林."""
    task_id = await _task(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(task_id, "project_leader"))
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))
    await set_task_cell(matrix_db, "project_leader", cell, False)

    statuses: tuple[TaskStatus, ...] = ("draft", "dry_run_in_progress")
    for status in statuses:
        await set_status(account_db, task_id, status)
        for browser, allowed in ((leader, expected), (reviewer, (False, False))):
            viewer = _data(await _read(browser, task_id))["viewer"]
            assert (viewer["canViewDataset"], viewer["canReplaceDataset"]) == allowed


async def test_undeclared_query_parameters_are_ignored(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 不認得的查詢參數不影響結果."""
    task_id = await _task(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(task_id, "project_leader"))

    plain = _data(await _read(leader, task_id))
    with_query = _data(
        await _read(leader, task_id, params={"tab": "member-management", "role": "annotator"})
    )

    assert with_query == plain


async def test_another_method_on_the_task_path_is_not_allowed(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    task_id = await _task(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(task_id, "project_leader"))

    response = await leader.request("PUT", detail_path(task_id), csrf=True, json={})

    assert_status(response, 405, "METHOD_NOT_ALLOWED")
    assert NAME not in response.text
