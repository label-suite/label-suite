"""Who the task-settings writes let in (spec task-settings "設定端點依授權四段擋下並以統一的錯誤
回應", "標記員從設定端點取不到任何設定或答案"; security-agent-rules S3; api-contract 各寫入端點
§錯誤).

Step 1 is ``401``; step 2 one ``404`` for every caller without an effective role; step 3
``403`` for a reviewer, a leader whose ``task.detail.edit`` cell is closed and an
annotator even when the matrix stores the annotator's cell as on; step 4 ``409
TASK_NOT_DRAFT`` for each status past draft, with the generic message. A missing CSRF
header is ``403 CSRF_FAILED`` before the route. Nothing is written by any refusal.
"""

import copy
import uuid
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import MembershipStatus
from app.modules.task.statuses import TaskStatus
from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.task_settings import (
    basic_info_path,
    create_task,
    impact_path,
    label_config_path,
    read_detail,
    send,
    set_status,
    version_count,
)

pytestmark = pytest.mark.integration

EDIT = "task.detail.edit"
NAME = "Sentiment review"
Body = Callable[[dict[str, Any]], dict[str, Any]]
Write = tuple[str, Callable[[uuid.UUID | str], str], Body]


def _label_config(detail: dict[str, Any]) -> dict[str, Any]:
    config = copy.deepcopy(detail["config"])
    config["outputs"][0]["config"]["label_options"][0]["name"] = "upbeat"
    return {"revision": detail["revision"], "config": config, "configFileName": None}


def _basic_info(detail: dict[str, Any]) -> dict[str, Any]:
    return {
        "revision": detail["revision"],
        "name": "A better name",
        "categories": detail["categories"],
        "inputType": detail["inputType"],
        "outputTypes": detail["outputTypes"],
        "fieldRoles": detail["fieldRoles"],
        "threadFields": detail["threadFields"],
        "acknowledgeResets": False,
    }


def _impact(detail: dict[str, Any]) -> dict[str, Any]:
    body = _basic_info(detail)
    del body["acknowledgeResets"]
    return body


WRITES: list[Write] = [
    ("POST", impact_path, _impact),
    ("PUT", basic_info_path, _basic_info),
    ("PUT", label_config_path, _label_config),
]
"""Each write endpoint: its method, path and a valid body built from the read settings."""


async def _assert_unchanged(
    db: AsyncSession, leader: Browser, task_id: uuid.UUID, before: dict[str, Any]
) -> None:
    assert await read_detail(leader, task_id) == before
    assert await version_count(db, task_id) == 1


@pytest.mark.parametrize(("method", "path", "body"), WRITES)
async def test_a_caller_without_a_session_must_sign_in(
    client: httpx.AsyncClient, account_db: AsyncSession, method: str, path: Any, body: Body
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await client.request(method, path(task_id), json=body(before))

    assert_status(response, 401, "AUTH_REQUIRED")
    await _assert_unchanged(account_db, leader, task_id, before)


@pytest.mark.parametrize(("method", "path", "body"), WRITES)
async def test_every_caller_without_an_effective_role_gets_one_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, method: str, path: Any, body: Body
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    creator = await add_creator(account_db)
    archived = await add_task(account_db, created_by=creator, archived_by=creator)
    archived_leader = await sign_in(
        client, account_db, "z@example.com", Role(archived.id, "project_leader")
    )
    outsider = await sign_in(client, account_db, "o@example.com")
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    lapsing: tuple[MembershipStatus, ...] = ("disabled", "invited", "removed")
    lapsed = [
        await sign_in(
            client, account_db, f"l{i}@example.com", Role(task_id, "project_leader", lapsing[i])
        )
        for i in range(len(lapsing))
    ]
    calls: list[tuple[Browser, uuid.UUID | str]] = [
        (leader, uuid.uuid4()),
        (archived_leader, archived.id),
        (leader, "not-a-uuid"),
        (outsider, task_id),
        *[(browser, task_id) for browser in lapsed],
        (admin, task_id),
    ]

    responses = [await send(b, method, path(t), body(before)) for b, t in calls]

    texts = {
        tuple(sorted((k, v) for k, v in r.json().items() if k not in {"traceId", "timestamp"}))
        for r in responses
    }
    for response in responses:
        assert_status(response, 404, "NOT_FOUND")
        assert NAME not in response.text
    assert len(texts) == 1
    await _assert_unchanged(account_db, leader, task_id, before)


def _assert_bare_refusal(response: httpx.Response) -> None:
    assert_status(response, 403, "PERMISSION_DENIED")
    for word in (NAME, "annotator", "reviewer", "project_leader", EDIT):
        assert word not in response.text


@pytest.mark.parametrize(("method", "path", "body"), WRITES)
async def test_a_reviewer_and_a_leader_whose_cell_is_closed_are_refused(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    method: str,
    path: Any,
    body: Body,
) -> None:
    """Scenarios: 審核員呼叫寫入端點被擋; 編輯任務設定那一格被關掉的專案負責人寫入被擋."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    _assert_bare_refusal(await send(reviewer, method, path(task_id), body(before)))
    await set_task_cell(matrix_db, "project_leader", EDIT, False)
    _assert_bare_refusal(await send(leader, method, path(task_id), body(before)))
    await set_task_cell(matrix_db, "project_leader", EDIT, True)

    await _assert_unchanged(account_db, leader, task_id, before)


@pytest.mark.parametrize(("method", "path", "body"), WRITES)
async def test_an_annotator_is_refused_even_when_the_matrix_stores_the_cell_as_on(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    method: str,
    path: Any,
    body: Body,
) -> None:
    """Scenario: 矩陣把標記員那一格存成開仍被擋 (the writes)."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))
    await set_task_cell(matrix_db, "annotator", EDIT, True)

    _assert_bare_refusal(await send(annotator, method, path(task_id), body(before)))
    await _assert_unchanged(account_db, leader, task_id, before)


PAST_DRAFT: list[TaskStatus] = [
    "dry_run_in_progress",
    "waiting_iaa_confirmation",
    "official_run_in_progress",
    "completed",
]


@pytest.mark.parametrize(("method", "path", "body"), WRITES)
@pytest.mark.parametrize("status", PAST_DRAFT)
async def test_a_task_past_draft_is_not_a_draft_and_still_readable(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    method: str,
    path: Any,
    body: Body,
    status: TaskStatus,
) -> None:
    """Scenarios: 離開草稿之後寫入回任務已不是草稿; 等待 IAA 確認時兩個區塊都寫不進去."""
    leader, task_id = await create_task(client, account_db)
    await set_status(account_db, task_id, status)
    before = await read_detail(leader, task_id)

    response = await send(
        leader, method, path(task_id), body(before), headers={"Accept-Language": "zh-TW"}
    )

    body_json = assert_error(response, 409, "TASK_NOT_DRAFT")
    assert body_json["message"] == "任務已不是草稿，無法進行這項操作。"
    await _assert_unchanged(account_db, leader, task_id, before)


@pytest.mark.parametrize(("method", "path", "body"), WRITES)
async def test_a_missing_csrf_header_is_refused_before_the_route(
    client: httpx.AsyncClient, account_db: AsyncSession, method: str, path: Any, body: Body
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await send(leader, method, path(task_id), body(before), csrf=False)

    assert_error(response, 403, "CSRF_FAILED")
    await _assert_unchanged(account_db, leader, task_id, before)
