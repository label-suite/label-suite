"""Who the task-settings writes let in (spec task-settings "設定端點依授權四段擋下並以統一的錯誤
回應", "標記員從設定端點取不到任何設定或答案"; security-agent-rules S3; api-contract 各寫入端點
§錯誤).

Step 1 is ``401``; step 2 one ``404`` for every caller without an effective role; step 3
``403`` for a reviewer, a leader whose ``task.detail.edit`` cell is closed and an
annotator even when the matrix stores the annotator's cell as on; step 4 ``409
TASK_NOT_DRAFT`` for each status past draft, with the generic message, except that the
guideline stays writable while the task waits for IAA confirmation and answers
``409 TASK_GUIDELINE_LOCKED`` after that. A missing CSRF
header is ``403 CSRF_FAILED`` before the route. Nothing is written by any refusal.
"""

import copy
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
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
from tests.support.task_create import PDF
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.task_settings import (
    basic_info_path,
    create_task,
    guideline_fields,
    impact_path,
    label_config_path,
    read_detail,
    roster_path,
    sampling_path,
    send,
    send_guideline,
    set_status,
    version_count,
)

pytestmark = pytest.mark.integration

EDIT = "task.detail.edit"
NAME = "Sentiment review"
Body = Callable[[dict[str, Any]], dict[str, Any]]
Sender = Callable[..., Awaitable[httpx.Response]]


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
        "listTitle": detail["listTitle"],
        "acknowledgeResets": False,
    }


def _sampling(detail: dict[str, Any]) -> dict[str, Any]:
    return {
        "revision": detail["revision"],
        "samplingValue": 20,
        "minAnnotators": 3,
        "isolationEnabled": True,
        "agreementThresholds": [],
    }


def _roster(detail: dict[str, Any]) -> dict[str, Any]:
    return {
        "revision": detail["revision"],
        "reviewers": [{"membershipId": str(uuid.uuid4()), "arbiter": False}],
    }


def _impact(detail: dict[str, Any]) -> dict[str, Any]:
    body = _basic_info(detail)
    del body["acknowledgeResets"]
    return body


@dataclass(frozen=True)
class Write:
    """One write endpoint: how to send a valid save built from the read settings.

    Attributes:
        name: The test id.
        sender: Sends the save as ``(browser, task_id, detail, **options)``.
        cell: The task-layer cell it needs.
        refusals: The step-4 refusal by status past draft; ``None`` means it passes.
    """

    name: str
    sender: Sender
    cell: str = EDIT
    refusals: dict[str, str | None] = field(default_factory=dict)


def _json(method: str, path: Callable[[uuid.UUID | str], str], body: Body) -> Sender:
    async def sender(
        browser: Browser, task_id: uuid.UUID | str, detail: dict[str, Any], **options: Any
    ) -> httpx.Response:
        return await send(browser, method, path(task_id), body(detail), **options)

    return sender


async def _guideline(
    browser: Browser, task_id: uuid.UUID | str, detail: dict[str, Any], **options: Any
) -> httpx.Response:
    fields = guideline_fields(detail, annotatorGuidelineText="Changed.")
    return await send_guideline(
        browser, task_id, fields, [("annotatorAttachments", "a.pdf", PDF)], **options
    )


DRAFT_ONLY = dict.fromkeys(
    ("dry_run_in_progress", "waiting_iaa_confirmation", "official_run_in_progress", "completed"),
    "TASK_NOT_DRAFT",
)

WRITES: list[Write] = [
    Write("impact", _json("POST", impact_path, _impact), refusals=DRAFT_ONLY),
    Write("basic", _json("PUT", basic_info_path, _basic_info), refusals=DRAFT_ONLY),
    Write("label", _json("PUT", label_config_path, _label_config), refusals=DRAFT_ONLY),
    Write("sampling", _json("PUT", sampling_path, _sampling), refusals=DRAFT_ONLY),
    Write(
        "roster",
        _json("PUT", roster_path, _roster),
        cell="task.members.manage",
        refusals=DRAFT_ONLY,
    ),
    Write(
        "guideline",
        _guideline,
        refusals={
            "dry_run_in_progress": "TASK_GUIDELINE_LOCKED",
            "waiting_iaa_confirmation": None,
            "official_run_in_progress": "TASK_GUIDELINE_LOCKED",
            "completed": "TASK_GUIDELINE_LOCKED",
        },
    ),
]
"""Each write endpoint, with a valid save built from the read settings."""

_IDS = [write.name for write in WRITES]


async def _assert_unchanged(
    db: AsyncSession, leader: Browser, task_id: uuid.UUID, before: dict[str, Any]
) -> None:
    assert await read_detail(leader, task_id) == before
    assert await version_count(db, task_id) == 1


@pytest.mark.parametrize("write", WRITES, ids=_IDS)
async def test_a_caller_without_a_session_must_sign_in(
    client: httpx.AsyncClient, account_db: AsyncSession, write: Write
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await write.sender(Browser(client), task_id, before, csrf=False)

    assert_status(response, 401, "AUTH_REQUIRED")
    await _assert_unchanged(account_db, leader, task_id, before)


@pytest.mark.parametrize("write", WRITES, ids=_IDS)
async def test_every_caller_without_an_effective_role_gets_one_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, write: Write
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

    responses = [await write.sender(b, t, before) for b, t in calls]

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
    for word in (NAME, "annotator", "reviewer", "project_leader", EDIT, "task.members.manage"):
        assert word not in response.text


@pytest.mark.parametrize("write", WRITES, ids=_IDS)
async def test_a_reviewer_and_a_leader_whose_cell_is_closed_are_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, write: Write
) -> None:
    """Scenarios: 審核員呼叫寫入端點被擋; 編輯任務設定那一格被關掉的專案負責人寫入被擋."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    _assert_bare_refusal(await write.sender(reviewer, task_id, before))
    await set_task_cell(matrix_db, "project_leader", write.cell, False)
    _assert_bare_refusal(await write.sender(leader, task_id, before))
    await set_task_cell(matrix_db, "project_leader", write.cell, True)

    await _assert_unchanged(account_db, leader, task_id, before)


@pytest.mark.parametrize("write", WRITES, ids=_IDS)
async def test_an_annotator_is_refused_even_when_the_matrix_stores_the_cell_as_on(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, write: Write
) -> None:
    """Scenario: 矩陣把標記員那一格存成開仍被擋 (the writes)."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))
    await set_task_cell(matrix_db, "annotator", write.cell, True)

    _assert_bare_refusal(await write.sender(annotator, task_id, before))
    await _assert_unchanged(account_db, leader, task_id, before)


async def test_a_reviewer_who_sends_a_broken_multipart_still_gets_only_a_refusal(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有編輯權的人送壞掉的內容仍只得到無權限 (the guideline)."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    response = await reviewer.request(
        "PUT",
        f"/api/v1/tasks/{task_id}/task-guideline",
        csrf=True,
        content=b"--x\r\nnot a form",
        headers={"Content-Type": "multipart/form-data; boundary=x"},
    )

    _assert_bare_refusal(response)
    await _assert_unchanged(account_db, leader, task_id, before)


PAST_DRAFT: list[TaskStatus] = [
    "dry_run_in_progress",
    "waiting_iaa_confirmation",
    "official_run_in_progress",
    "completed",
]


@pytest.mark.parametrize("write", WRITES, ids=_IDS)
@pytest.mark.parametrize("status", PAST_DRAFT)
async def test_a_task_past_draft_is_refused_by_status_and_still_readable(
    client: httpx.AsyncClient, account_db: AsyncSession, write: Write, status: TaskStatus
) -> None:
    """Scenarios: 離開草稿之後寫入回任務已不是草稿; 等待 IAA 確認時只有標記說明能寫."""
    leader, task_id = await create_task(client, account_db)
    await set_status(account_db, task_id, status)
    before = await read_detail(leader, task_id)

    response = await write.sender(leader, task_id, before, headers={"Accept-Language": "zh-TW"})

    code = write.refusals[status]
    if code is None:
        assert response.status_code == 200, response.text
        return
    body_json = assert_error(response, 409, code)
    if code == "TASK_NOT_DRAFT":
        assert body_json["message"] == "任務已不是草稿，無法進行這項操作。"
    await _assert_unchanged(account_db, leader, task_id, before)


@pytest.mark.parametrize("write", WRITES, ids=_IDS)
async def test_a_missing_csrf_header_is_refused_before_the_route(
    client: httpx.AsyncClient, account_db: AsyncSession, write: Write
) -> None:
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)

    response = await write.sender(leader, task_id, before, csrf=False)

    assert_error(response, 403, "CSRF_FAILED")
    await _assert_unchanged(account_db, leader, task_id, before)
