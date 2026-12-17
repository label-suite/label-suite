"""Searching platform accounts to add to a task (spec task-members "搜尋平台成員只回啟用中帳號
且有筆數上限"; api-contract §getTaskMemberSearch; clarification Q7).

The keyword matches part of a name or an Email in any letter case; only active, undeleted
accounts come back, never those already holding the role in the task, and never more than
twenty. A keyword under two characters after trimming answers nothing without a query.
"""

import uuid
from collections.abc import Collection
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.service import member_directory
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_list import user_id_of
from tests.support.task_members import add_member, search_path
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration


async def _search(browser: Browser, task_id: uuid.UUID, keyword: str, role: str) -> list[Any]:
    response = await browser.request(
        "GET", search_path(task_id), params={"keyword": keyword, "taskRole": role}
    )
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    data = response.json()["data"]
    assert set(data) == {"items"}
    items: list[Any] = data["items"]
    return items


async def test_a_name_or_email_part_matches_in_any_case(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 搜尋可用三種條件."""
    leader, task_id = await create_task(client, account_db)
    ann = await add_user(account_db, email="ann.lin@example.com", name="林安")
    await add_user(account_db, email="bob@example.com", name="Bob Wu")

    by_name = await _search(leader, task_id, "林安", "annotator")
    by_email = await _search(leader, task_id, "ANN.LIN", "annotator")
    by_part = await _search(leader, task_id, "  wu ", "reviewer")

    assert by_name == [
        {
            "userId": str(ann.id),
            "name": "林安",
            "email": "ann.lin@example.com",
            "activeTaskCount": 0,
        }
    ]
    assert [item["email"] for item in by_email] == ["ann.lin@example.com"]
    assert [item["name"] for item in by_part] == ["Bob Wu"]


async def test_holders_of_the_same_role_are_left_out_but_not_of_another(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 已是同角色的人不出現在搜尋結果."""
    leader, task_id = await create_task(client, account_db)
    await add_member(account_db, task_id, "Kim Annotator", "annotator")
    await add_member(account_db, task_id, "Kim Disabled", "annotator", "disabled")
    await add_member(account_db, task_id, "Kim Removed", "annotator", "removed")

    annotators = await _search(leader, task_id, "kim", "annotator")
    reviewers = await _search(leader, task_id, "kim", "reviewer")

    assert [item["name"] for item in annotators] == ["Kim Removed"]
    assert [item["name"] for item in reviewers] == [
        "Kim Annotator",
        "Kim Disabled",
        "Kim Removed",
    ]


async def test_disabled_and_deleted_accounts_never_come_back(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    await add_user(account_db, email="zoe.off@example.com", name="Zoe Off", is_active=False)
    await add_user(account_db, email="zoe.gone@example.com", name="Zoe Gone", anonymized=True)
    await add_user(account_db, email="zoe.on@example.com", name="Zoe On")

    assert [item["name"] for item in await _search(leader, task_id, "zoe", "annotator")] == [
        "Zoe On"
    ]


async def test_more_than_twenty_matches_return_twenty_without_a_flag(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    for index in range(22):
        await add_user(account_db, email=f"many{index:02}@example.com", name=f"Many {index:02}")

    response = await leader.request(
        "GET", search_path(task_id), params={"keyword": "many", "taskRole": "annotator"}
    )

    assert len(response.json()["data"]["items"]) == 20
    assert "truncated" not in response.text


async def test_a_short_keyword_answers_nothing_without_searching(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 關鍵字未滿 2 個字不搜尋."""
    leader, task_id = await create_task(client, account_db)
    await add_user(account_db, email="a@example.com", name="A")
    calls: list[str] = []
    original = member_directory.search

    async def spy(db: Any, keyword: str, *, exclude_ids: Collection[uuid.UUID], limit: int) -> Any:
        calls.append(keyword)
        return await original(db, keyword, exclude_ids=exclude_ids, limit=limit)

    # nosemgrep: label-suite-test-self-mock-object -- T4 spy only, the real search still runs
    monkeypatch.setattr(member_directory, "search", spy)

    assert await _search(leader, task_id, " a ", "annotator") == []
    assert await _search(leader, task_id, "", "annotator") == []
    assert calls == []


async def test_the_active_task_count_counts_only_ongoing_tasks(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    busy = await add_user(account_db, email="busy@example.com", name="Busy")
    creator = await user_id_of(account_db, "leader@example.com")
    ongoing = await add_task(account_db, created_by=creator, status="official_run_in_progress")
    draft = await add_task(account_db, created_by=creator)
    done = await add_task(account_db, created_by=creator, status="completed")
    archived = await add_task(account_db, created_by=creator, archived_by=creator)
    paused = await add_task(account_db, created_by=creator)
    for task, role in ((ongoing, "annotator"), (ongoing, "reviewer"), (draft, "annotator")):
        await add_membership(account_db, task_id=task.id, user_id=busy.id, task_role=role)
    for task in (done, archived):
        await add_membership(account_db, task_id=task.id, user_id=busy.id)
    await add_membership(
        account_db, task_id=paused.id, user_id=busy.id, membership_status="disabled"
    )

    (found,) = await _search(leader, task_id, "busy", "reviewer")

    assert found["activeTaskCount"] == 2


@pytest.mark.parametrize(
    "params",
    [
        {"taskRole": "annotator"},
        {"keyword": "ab"},
        {"keyword": "x" * 101, "taskRole": "annotator"},
        {"keyword": "ab", "taskRole": "project_leader"},
        {"keyword": "ab", "taskRole": "owner"},
    ],
)
async def test_a_missing_or_malformed_query_is_a_validation_failure(
    client: httpx.AsyncClient, account_db: AsyncSession, params: dict[str, str]
) -> None:
    leader, task_id = await create_task(client, account_db)

    response = await leader.request("GET", search_path(task_id), params=params)

    assert_status(response, 422, "VALIDATION_FAILED")
    assert "x" * 101 not in response.text
