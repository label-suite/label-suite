"""Who the annotation list lets in, and in which order (spec annotation-list-access "看不到的任務
一律是同一個找不到", "標記清單只依路徑上的作用角色讀取"; api-contract §授權順序).

Every refusal goes through the real route, login, memberships and matrix. A task somebody
cannot see answers the same whatever the reason is, and before anything else is checked.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.models import Task
from tests.factories.tasks import add_task
from tests.support.annotation_list import ITEMS, TASK, TASKS, acting_path
from tests.support.browser import Browser
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

NAME = "CANARY-TASK-NAME"
PARTS = (TASK, ITEMS)


async def _task(db: AsyncSession, creator: uuid.UUID, *, published: bool = True) -> Task:
    task = await add_task(db, created_by=creator, name=NAME, status="dry_run_in_progress")
    if published:
        await add_trial_round(db, task.id)
    return task


async def _get(browser: Browser, path: str, **params: Any) -> httpx.Response:
    return await browser.request(
        "GET", path, params={"runType": "dry_run", **params}, headers={"Accept-Language": "en"}
    )


def _refusal(response: httpx.Response, status: int, code: str) -> tuple[Any, list[str]]:
    """Assert a refusal that names nothing; return what two of them may have in common."""
    body = response.json()
    assert (response.status_code, body["code"], body["data"]) == (status, code, None)
    assert NAME not in response.text
    assert "itemCount" not in response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" in response.headers["Vary"]
    # The two accepted differences: which request it was and when it was answered. Neither says
    # anything about the task; everything else has to be the same.
    del body["traceId"], body["timestamp"]
    return body, sorted(response.headers)


@pytest.mark.parametrize("part", PARTS)
async def test_four_tasks_that_cannot_be_seen_answer_alike(
    client: httpx.AsyncClient, account_db: AsyncSession, part: str
) -> None:
    """Scenario: 四種看不到的回應相同."""
    creator = await add_creator(account_db)
    archived = await _task(account_db, creator)
    unpublished = await _task(account_db, creator, published=False)
    reviewed = await _task(account_db, creator)
    caller = await sign_in(
        client,
        account_db,
        "a@example.com",
        Role(archived.id, "annotator"),
        Role(unpublished.id, "annotator"),
        Role(reviewed.id, "reviewer"),
    )
    row = await account_db.get_one(Task, archived.id)
    row.archived_at, row.archived_by_user_id = row.updated_at, creator
    await account_db.commit()

    told = [
        _refusal(await _get(caller, acting_path(task_id, "annotator", part)), 404, "NOT_FOUND")
        for task_id in (uuid.uuid4(), archived.id, unpublished.id, reviewed.id)
    ]

    assert all(each == told[0] for each in told)


@pytest.mark.parametrize("part", PARTS)
async def test_a_project_leader_has_no_acting_role_here(
    client: httpx.AsyncClient, account_db: AsyncSession, part: str
) -> None:
    """Scenario: 專案負責人與不認得的作用角色."""
    task = await _task(account_db, await add_creator(account_db))
    leader = await sign_in(client, account_db, "l@example.com", Role(task.id, "project_leader"))

    told = [
        _refusal(await _get(leader, path), 404, "NOT_FOUND")
        for path in (
            acting_path(task.id, "project_leader", part),
            acting_path(task.id, "owner", part),
            acting_path("not-a-task", "annotator", part),
        )
    ]

    assert all(each == told[0] for each in told)


@pytest.mark.parametrize("part", PARTS)
async def test_a_system_administrator_sees_no_more(
    client: httpx.AsyncClient, account_db: AsyncSession, part: str
) -> None:
    task = await _task(account_db, await add_creator(account_db))
    admin = await sign_in(client, account_db, "s@example.com", system_role="super_admin")

    for role in ("annotator", "reviewer"):
        _refusal(await _get(admin, acting_path(task.id, role, part)), 404, "NOT_FOUND")


@pytest.mark.parametrize("part", PARTS)
@pytest.mark.parametrize(
    ("role", "key"), [("annotator", "annotation.annotate"), ("reviewer", "annotation.review")]
)
async def test_never_published_comes_before_not_being_allowed(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    part: str,
    role: TaskRole,
    key: str,
) -> None:
    """Scenario: 從沒發布過而權限也被關掉."""
    creator = await add_creator(account_db)
    unpublished = await _task(account_db, creator, published=False)
    published = await _task(account_db, creator)
    caller = await sign_in(
        client, account_db, "a@example.com", Role(unpublished.id, role), Role(published.id, role)
    )
    await set_task_cell(matrix_db, role, key, False)

    hidden = await _get(caller, acting_path(unpublished.id, role, part))
    refused = await _get(caller, acting_path(published.id, role, part))

    _refusal(hidden, 404, "NOT_FOUND")
    _refusal(refused, 403, "PERMISSION_DENIED")


async def test_without_a_sign_in_nothing_is_told(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有登入."""
    task = await _task(account_db, await add_creator(account_db))
    nobody = Browser(client)

    paths = [TASKS] + [
        acting_path(task_id, "annotator", part)
        for task_id in (task.id, uuid.uuid4())
        for part in PARTS
    ]
    for path in paths:
        _refusal(await _get(nobody, path), 401, "AUTH_REQUIRED")


async def test_a_task_that_cannot_be_seen_comes_before_the_shape(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 看不到的任務先於形狀."""
    task = await _task(account_db, await add_creator(account_db))
    outsider = await sign_in(client, account_db, "o@example.com")
    path = acting_path(task.id, "annotator", ITEMS)

    wrong = await _get(outsider, path, status="CANARY-status", runType="CANARY-stage")

    _refusal(wrong, 404, "NOT_FOUND")
    assert "CANARY" not in wrong.text


@pytest.mark.parametrize(
    ("part", "params", "field"),
    [
        (ITEMS, {}, "runType"),
        (ITEMS, {"runType": "final"}, "runType"),
        (ITEMS, {"runType": "dry_run", "status": "draft"}, "status"),
        (ITEMS, {"runType": "dry_run", "limit": 0}, "limit"),
        (ITEMS, {"runType": "dry_run", "limit": 101}, "limit"),
        (ITEMS, {"runType": "dry_run", "offset": -1}, "offset"),
        (TASK, {}, "runType"),
        (TASK, {"runType": ""}, "runType"),
        (None, {"limit": 0}, "limit"),
        (None, {"limit": 101}, "limit"),
        (None, {"offset": -1}, "offset"),
    ],
)
async def test_a_wrong_shape_is_not_guessed(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    part: str | None,
    params: dict[str, Any],
    field: str,
) -> None:
    """Scenario: 形狀不對與超過最後一頁 (the shapes)."""
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(client, account_db, "a@example.com", Role(task.id, "annotator"))
    path = TASKS if part is None else acting_path(task.id, "annotator", part)

    response = await caller.request("GET", path, params=params)

    assert (response.status_code, response.json()["code"]) == (422, "VALIDATION_FAILED")
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" in response.headers["Vary"]
    assert [error["field"] for error in response.json()["errors"]] == [field]
