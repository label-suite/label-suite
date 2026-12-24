"""Who ``getTaskOverview`` lets in (spec task-overview "讀取概覽只給專案負責人與審核員";
security-agent-rules S3, S4; api-contract §getTaskOverview 錯誤).

The task has a round that ended, so a leak would show: no refusal carries the round, a
count, the status, an agreement or the task's name. An annotator is refused whatever the matrix
stores.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.publications import overview_path
from tests.support.random_text import without_random
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.task_members import add_member
from tests.support.trial_rounds import add_result, add_trial_round

pytestmark = pytest.mark.integration

NAME = "Overview task"
WORDS = (
    NAME,
    "waiting_iaa_confirmation",
    "Round",
    "ItemCount",
    "itemCount",
    "iaa",
    "7341",
    "progress",
    "agreement",
    "0.8231",
    "rejectionReason",
    "eviewerCount",
)


async def _read(browser: Browser, task_id: uuid.UUID | str) -> httpx.Response:
    return await browser.request("GET", overview_path(task_id), headers={"Accept-Language": "en"})


def _refusal(response: httpx.Response, status: int, code: str) -> dict[str, Any]:
    """Assert a refusal that says nothing about the task; return what two may share."""
    body = assert_status(response, status, code)
    text = without_random(response.text)
    for word in WORDS:
        assert word not in text
    return {key: value for key, value in body.items() if key not in {"traceId", "timestamp"}}


async def test_an_annotator_and_a_non_member_never_read_the_overview(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 標記員與非成員讀不到概覽; 沒有專案負責人角色的人拿不到人數."""
    creator = await add_creator(account_db)
    task = await add_task(
        account_db, created_by=creator, name=NAME, status="waiting_iaa_confirmation"
    )
    row = await add_trial_round(account_db, task.id, item_count=7341, ended=True, iaa_status="done")
    await add_result(account_db, row.round_id, 0.8231)
    for name in ("Ann", "Bob"):
        await add_member(account_db, task.id, name, "reviewer")
    annotator = await sign_in(client, account_db, "n@example.com", Role(task.id, "annotator"))

    stored_off = _refusal(await _read(annotator, task.id), 403, "PERMISSION_DENIED")
    await set_task_cell(matrix_db, "annotator", "task.detail.view", True)
    stored_on = _refusal(await _read(annotator, task.id), 403, "PERMISSION_DENIED")
    assert stored_on == stored_off

    outsiders = [
        await sign_in(client, account_db, "o@example.com"),
        await sign_in(client, account_db, "admin@example.com", system_role="super_admin"),
        await sign_in(
            client, account_db, "d@example.com", Role(task.id, "project_leader", "disabled")
        ),
        await sign_in(client, account_db, "x@example.com", Role(task.id, "reviewer", "removed")),
    ]
    missing = [_refusal(await _read(outsider, task.id), 404, "NOT_FOUND") for outsider in outsiders]
    missing.append(_refusal(await _read(annotator, uuid.uuid4()), 404, "NOT_FOUND"))
    missing.append(_refusal(await _read(annotator, "not-a-uuid"), 404, "NOT_FOUND"))
    assert all(body == missing[0] for body in missing)

    _refusal(await _read(Browser(client), task.id), 401, "AUTH_REQUIRED")
