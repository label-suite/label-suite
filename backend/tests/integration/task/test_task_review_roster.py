"""Reading and saving a task's review roster (spec task-settings "審核名冊的人選只有啟用中的審核
員", "儲存審核名冊至少一位非仲裁者的審核員"; api-contract §getTaskReviewRoster,
§updateTaskReviewRoster, U9; clarification Q3).

The eligible reviewers are the task's active reviewers, roster members first in roster order; no
Email. A save replaces the rows of active reviewers only, so a disabled reviewer's row
stays and counts again when the reviewer is enabled. Both endpoints use the
``task.members.manage`` cell, not ``task.detail.edit``.
"""

import uuid
from datetime import timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.modules.task.models import Task, TaskMembership, TaskReviewerRosterMember
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_authz import assert_status
from tests.support.task_list import set_task_cell
from tests.support.task_settings import create_task, read_detail, roster_path, send, set_status

pytestmark = pytest.mark.integration


async def _member(
    db: AsyncSession, task_id: uuid.UUID, name: str, role: Any = "reviewer", status: Any = "active"
) -> uuid.UUID:
    user = await add_user(db, email=f"{name.lower()}@example.com", name=name)
    membership = await add_membership(
        db, task_id=task_id, user_id=user.id, task_role=role, membership_status=status
    )
    return membership.id


async def _roster(browser: Browser, task_id: uuid.UUID) -> dict[str, Any]:
    response = await browser.request("GET", roster_path(task_id))
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    data: dict[str, Any] = response.json()["data"]
    return data


async def _save(
    browser: Browser, task_id: uuid.UUID, reviewers: list[dict[str, Any]], revision: str = ""
) -> httpx.Response:
    revision = revision or (await read_detail(browser, task_id))["revision"]
    body = {"revision": revision, "reviewers": reviewers}
    return await send(browser, "PUT", roster_path(task_id), body)


def _entry(membership_id: uuid.UUID, arbiter: bool = False) -> dict[str, Any]:
    return {"membershipId": str(membership_id), "arbiter": arbiter}


async def test_the_eligible_reviewers_are_the_active_reviewers_roster_first(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 仲裁者人選限審核員 (the server half: only active reviewers)."""
    leader, task_id = await create_task(client, account_db)
    first = await _member(account_db, task_id, "Ann")
    second = await _member(account_db, task_id, "Bob")
    await _member(account_db, task_id, "Cid", status="disabled")
    await _member(account_db, task_id, "Dee", role="annotator")
    await _member(account_db, task_id, "Eve", status="removed")
    assert (await _save(leader, task_id, [_entry(second, True), _entry(first)])).status_code == 200
    await set_status(account_db, task_id, "official_run_in_progress")

    data = await _roster(leader, task_id)

    assert data["revision"] == (await read_detail(leader, task_id))["revision"]
    assert data["eligibleReviewers"] == [
        {
            "membershipId": str(second),
            "name": "Bob",
            "deletedCode": None,
            "selected": True,
            "arbiter": True,
        },
        {
            "membershipId": str(first),
            "name": "Ann",
            "deletedCode": None,
            "selected": True,
            "arbiter": False,
        },
    ]
    assert "@example.com" not in str(data)


async def test_eligible_reviewers_off_the_roster_follow_by_join_time(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    first = await _member(account_db, task_id, "Ann")
    second = await _member(account_db, task_id, "Bob")
    await account_db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == first)
        .values(created_at=utc_now() + timedelta(minutes=5))
    )
    await account_db.commit()

    data = await _roster(leader, task_id)

    assert [c["membershipId"] for c in data["eligibleReviewers"]] == [str(second), str(first)]
    assert not any(c["selected"] or c["arbiter"] for c in data["eligibleReviewers"])


async def test_two_reviewers_one_an_arbiter_are_saved(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 勾兩位審核員其中一位是仲裁者; 留一位非仲裁者的審核員就存得起來."""
    leader, task_id = await create_task(client, account_db)
    first = await _member(account_db, task_id, "Ann")
    second = await _member(account_db, task_id, "Bob")
    before = await read_detail(leader, task_id)

    response = await _save(leader, task_id, [_entry(first), _entry(second, True)])

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["review"] == {"reviewerCount": 2, "arbiterCount": 1}
    assert data["revision"] != before["revision"]


async def test_no_arbiter_at_all_is_saved(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 仲裁者留空不擋存檔."""
    leader, task_id = await create_task(client, account_db)
    first = await _member(account_db, task_id, "Ann")

    response = await _save(leader, task_id, [_entry(first)])

    assert response.json()["data"]["review"] == {"reviewerCount": 1, "arbiterCount": 0}


def _problems(response: httpx.Response) -> list[tuple[str, str]]:
    body = assert_status(response, 400, "TASK_SETTINGS_INVALID")
    return [(e["field"], e["code"]) for e in body["errors"]]


async def test_every_problem_is_listed_and_the_roster_stays(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 一個審核員都沒勾會被擋; 審核員全被勾成仲裁者會被擋."""
    leader, task_id = await create_task(client, account_db)
    first = await _member(account_db, task_id, "Ann")
    second = await _member(account_db, task_id, "Bob")
    annotator = await _member(account_db, task_id, "Dee", role="annotator")
    assert (await _save(leader, task_id, [_entry(first), _entry(second)])).status_code == 200
    before = await read_detail(leader, task_id)

    empty = await _save(leader, task_id, [])
    all_arbiters = await _save(leader, task_id, [_entry(first, True), _entry(second, True)])
    mixed = await _save(
        leader,
        task_id,
        [_entry(first, True), _entry(annotator, True), _entry(first, True)],
    )

    assert _problems(empty) == [("reviewers", "required")]
    assert _problems(all_arbiters) == [("reviewers", "no_plain_reviewer")]
    assert _problems(mixed) == [
        ("reviewers.1.membershipId", "not_assignable"),
        ("reviewers.2.membershipId", "duplicate"),
        ("reviewers", "no_plain_reviewer"),
    ]
    assert str(annotator) not in mixed.text and str(first) not in mixed.text
    assert await read_detail(leader, task_id) == before


async def test_a_disabled_reviewers_row_is_kept_and_counts_again_when_enabled(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    first = await _member(account_db, task_id, "Ann")
    second = await _member(account_db, task_id, "Bob")
    assert (await _save(leader, task_id, [_entry(first), _entry(second, True)])).status_code == 200
    await _set_status(account_db, task_id, second, "disabled")

    saved = await _save(leader, task_id, [_entry(first)])

    assert saved.json()["data"]["review"] == {"reviewerCount": 1, "arbiterCount": 0}
    await _set_status(account_db, task_id, second, "active")
    restored = await read_detail(leader, task_id)
    assert restored["review"] == {"reviewerCount": 2, "arbiterCount": 1}
    rows = (
        await account_db.scalars(
            select(TaskReviewerRosterMember.reviewer_membership_id).where(
                TaskReviewerRosterMember.task_id == task_id
            )
        )
    ).all()
    assert set(rows) == {first, second}


async def _set_status(
    db: AsyncSession, task_id: uuid.UUID, membership_id: uuid.UUID, status: str
) -> None:
    """Change a membership's status and move the task on, as a member change does."""
    await db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == membership_id)
        .values(membership_status=status)
    )
    await db.execute(update(Task).where(Task.id == task_id).values(updated_at=utc_now()))
    await db.commit()


async def test_a_reviewer_disabled_after_the_read_makes_the_save_a_conflict(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """U9: the member change moved the revision on, so the old one is refused."""
    leader, task_id = await create_task(client, account_db)
    first = await _member(account_db, task_id, "Ann")
    second = await _member(account_db, task_id, "Bob")
    read = await _roster(leader, task_id)
    await _set_status(account_db, task_id, second, "disabled")

    response = await _save(leader, task_id, [_entry(first), _entry(second)], read["revision"])

    assert_error(response, 409, "TASK_SETTINGS_CONFLICT")
    assert (await read_detail(leader, task_id))["review"]["reviewerCount"] == 0


async def test_a_roster_over_five_hundred_entries_is_a_validation_failure(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)

    response = await _save(leader, task_id, [_entry(uuid.uuid4()) for _ in range(501)])

    assert_status(response, 422, "VALIDATION_FAILED")


async def test_the_roster_uses_the_member_cell_not_the_edit_cell(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Clarification Q3: reading and saving the roster follow 管理任務成員."""
    leader, task_id = await create_task(client, account_db)
    first = await _member(account_db, task_id, "Ann")

    await set_task_cell(matrix_db, "project_leader", "task.detail.edit", False)
    assert (await leader.request("GET", roster_path(task_id))).status_code == 200
    assert (await _save(leader, task_id, [_entry(first)])).status_code == 200
    await set_task_cell(matrix_db, "project_leader", "task.detail.edit", True)
    await set_task_cell(matrix_db, "project_leader", "task.members.manage", False)

    read = await leader.request("GET", roster_path(task_id))
    write = await _save(leader, task_id, [_entry(first)])

    assert_status(read, 403, "PERMISSION_DENIED")
    assert_status(write, 403, "PERMISSION_DENIED")
