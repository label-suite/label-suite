"""Who the annotation workspace lets in, and in which order (spec annotation-workspace-access
"標記工作區只以標記員身分讀", "看不到的都是同一個找不到"; api-contract §授權順序).

Every refusal goes through the real route, login, memberships and matrix. A task somebody
cannot see answers the same whatever the reason is, and before anything else is checked.
"""

import uuid
from collections.abc import Sequence
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import Task
from tests.factories.tasks import add_task
from tests.support.annotation_list import set_task
from tests.support.annotation_workspace import PARTS, QUEUE, part_path
from tests.support.browser import Browser
from tests.support.leak_scan import sent_statements
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

each_part = pytest.mark.parametrize("part", PARTS)

NAME = "CANARY-TASK-NAME"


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
    """Assert a refusal that names nothing; return what two of them have to have in common."""
    body = response.json()
    assert (response.status_code, body["code"], body["data"]) == (status, code, None)
    assert "CANARY" not in response.text
    assert "itemCount" not in response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" in response.headers["Vary"]
    # Which request it was and when it was answered: neither says anything about the task.
    del body["traceId"], body["timestamp"]
    return body, sorted(response.headers)


def _all_alike(told: Sequence[tuple[Any, list[str]]]) -> bool:
    return all(each == told[0] for each in told)


@each_part
async def test_the_tasks_that_cannot_be_seen_answer_alike(
    client: httpx.AsyncClient, account_db: AsyncSession, part: str
) -> None:
    """Scenario: 看不到任務的回應相同."""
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
    await set_task(
        account_db, archived.id, archived_at=archived.updated_at, archived_by_user_id=creator
    )

    told = [
        _refusal(await _get(caller, part_path(task_id, part)), 404, "NOT_FOUND")
        for task_id in (uuid.uuid4(), archived.id, unpublished.id, reviewed.id, "CANARY-no-task")
    ]

    assert _all_alike(told)


@each_part
async def test_no_other_acting_role_gets_in(
    app: FastAPI,
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    part: str,
) -> None:
    """Scenario: 其他作用角色; the matrix is not even read."""
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(
        client,
        account_db,
        "all@example.com",
        Role(task.id, "annotator"),
        Role(task.id, "reviewer"),
        Role(task.id, "project_leader"),
    )

    await set_task_cell(matrix_db, "annotator", "annotation.annotate", False)
    engine = app.state.engine.sync_engine

    with sent_statements(engine) as sent:
        told = [
            _refusal(await _get(caller, part_path(task.id, part, role)), 404, "NOT_FOUND")
            for role in ("reviewer", "project_leader", "owner")
        ]

    assert _all_alike(told)
    assert sent
    assert not [statement for statement in sent if "admin_role_permission" in statement]
    with sent_statements(engine) as sent:
        await _get(caller, part_path(task.id, part))
    assert [statement for statement in sent if "admin_role_permission" in statement]


@each_part
async def test_the_annotators_of_no_task_and_administrators_are_refused_alike(
    client: httpx.AsyncClient, account_db: AsyncSession, part: str
) -> None:
    """Scenario: 網址參數不能建立身分 (somebody without a role)."""
    task = await _task(account_db, await add_creator(account_db))
    outsider = await sign_in(client, account_db, "o@example.com")
    admin = await sign_in(client, account_db, "s@example.com", system_role="super_admin")
    path = part_path(task.id, part)

    told = [
        _refusal(await _get(outsider, path), 404, "NOT_FOUND"),
        _refusal(
            await _get(outsider, path, annotator_id="CANARY-a", reviewer_id="CANARY-r"),
            404,
            "NOT_FOUND",
        ),
        _refusal(await _get(admin, path), 404, "NOT_FOUND"),
    ]

    assert _all_alike(told)


@each_part
async def test_without_a_sign_in_nothing_is_told(
    client: httpx.AsyncClient, account_db: AsyncSession, part: str
) -> None:
    """Scenario: 沒有登入與權限關掉 (without a sign-in)."""
    task = await _task(account_db, await add_creator(account_db))

    told = [
        _refusal(await _get(Browser(client), part_path(task_id, part)), 401, "AUTH_REQUIRED")
        for task_id in (task.id, uuid.uuid4())
    ]

    assert _all_alike(told)


@each_part
async def test_a_role_that_is_switched_off_is_forbidden_but_only_where_it_can_see(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, part: str
) -> None:
    """Scenario: 沒有登入與權限關掉 (the cell is off)."""
    creator = await add_creator(account_db)
    published = await _task(account_db, creator)
    unpublished = await _task(account_db, creator, published=False)
    caller = await sign_in(
        client,
        account_db,
        "a@example.com",
        Role(published.id, "annotator"),
        Role(unpublished.id, "annotator"),
    )
    await set_task_cell(matrix_db, "annotator", "annotation.annotate", False)

    refused = await _get(caller, part_path(published.id, part))
    hidden = await _get(caller, part_path(unpublished.id, part))

    _refusal(refused, 403, "PERMISSION_DENIED")
    _refusal(hidden, 404, "NOT_FOUND")


@pytest.mark.parametrize(
    ("part", "params", "field"),
    [
        *((part, {"runType": None}, "runType") for part in PARTS),
        *((part, {"runType": "final"}, "runType") for part in PARTS),
        (QUEUE, {"limit": 0}, "limit"),
        (QUEUE, {"limit": 101}, "limit"),
        (QUEUE, {"offset": -1}, "offset"),
    ],
)
async def test_a_wrong_shape_is_not_guessed_and_comes_after_the_task(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    part: str,
    params: dict[str, Any],
    field: str,
) -> None:
    """Scenario: 形狀不對與超過最後一頁 (the shapes)."""
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(client, account_db, "a@example.com", Role(task.id, "annotator"))
    outsider = await sign_in(client, account_db, "o@example.com")
    path = part_path(task.id, part)
    both = {"runType": "dry_run", **params}
    sent = {name: value for name, value in both.items() if value is not None}

    wrong = await caller.request("GET", path, params=sent)
    unseen = await outsider.request("GET", path, params=sent, headers={"Accept-Language": "en"})

    assert (wrong.status_code, wrong.json()["code"]) == (422, "VALIDATION_FAILED")
    assert wrong.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" in wrong.headers["Vary"]
    assert [error["field"] for error in wrong.json()["errors"]] == [field]
    _refusal(unseen, 404, "NOT_FOUND")
