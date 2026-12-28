"""What ``sort`` of the member overview takes, and who gets that far (spec task-members
"名單以外的排序被拒絕", "帶排序也拿不到別人的姓名"; api-contract §getTaskMemberOverview).
"""

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, set_task_cell, sign_in, user_id_of
from tests.support.task_members import (
    MEMBER_SORTS,
    add_invitation,
    add_member,
    overview,
    overview_path,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

NAME, INVITED = "CANARY-Member", "canary-invited@example.com"


async def _task(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Browser, uuid.UUID]:
    """Create a task with a member and an invitation nobody but its leader may see."""
    leader, task_id = await create_task(client, db)
    await add_member(db, task_id, NAME)
    inviter = await user_id_of(db, "leader@example.com")
    await add_invitation(db, task_id, INVITED, "reviewer", inviter)
    return leader, task_id


@pytest.mark.parametrize("sort", ["status.asc", "name", "NAME.ASC", ""])
async def test_an_order_that_is_not_listed_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, sort: str
) -> None:
    """Scenario: 名單以外的排序被拒絕."""
    leader, task_id = await create_task(client, account_db)

    response = await leader.request("GET", overview_path(task_id), params={"sort": sort})

    assert_status(response, 422, "VALIDATION_FAILED")
    (error,) = response.json()["errors"]
    assert (error["location"], error["field"], error["code"]) == ("query", "sort", "literal_error")


async def test_each_listed_order_is_taken_and_joining_is_the_default(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await _task(client, account_db)

    answers = {sort: await overview(leader, task_id, sort=sort) for sort in MEMBER_SORTS}

    assert all(answer["members"]["total"] == 3 for answer in answers.values())
    assert await overview(leader, task_id) == answers["joined_at.asc"]


async def test_no_order_gets_anyone_else_a_name(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 帶排序也拿不到別人的姓名; the refusal comes before the order is looked at."""
    leader, task_id = await _task(client, account_db)
    other_leader, _ = await create_task(client, account_db, "other@example.com")
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))
    await set_task_cell(matrix_db, "project_leader", "task.members.manage", False)
    callers = (
        (Browser(client), 401, "AUTH_REQUIRED"),
        (admin, 404, "NOT_FOUND"),
        (other_leader, 404, "NOT_FOUND"),
        (reviewer, 403, "PERMISSION_DENIED"),
        (annotator, 403, "PERMISSION_DENIED"),
        (leader, 403, "PERMISSION_DENIED"),
    )

    for caller, status, code in callers:
        for sort in ("name.asc", "status.asc"):
            response = await caller.request("GET", overview_path(task_id), params={"sort": sort})

            assert_status(response, status, code)
            assert not response.json()["errors"]
            for word in (NAME.lower(), INVITED, "@example.com", "literal_error"):
                assert word not in response.text.lower()
