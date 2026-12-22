"""Adding, disabling, enabling and removing task members (spec task-members "加入成員直接啟用",
"停用、啟用與移除只作用在那一列", "最後一位專案負責人不能停用或移除"; api-contract
§createTaskMembership, §updateTaskMembershipStatus, §deleteTaskMembership; design D7).

Every member write locks the task row first, so the last-leader rule cannot be raced, and
moves the task's revision on. A change acts on one membership row only; the person's other
roles stay. Removing keeps the row as ``removed``; it is then gone from every endpoint.
"""

import asyncio
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskMemberInvitation, TaskMembership
from app.modules.task.statuses import TaskStatus
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in, user_id_of
from tests.support.task_members import (
    add_invitation,
    add_member,
    json_request,
    membership_path,
    memberships_path,
    overview,
    status_path,
)
from tests.support.task_settings import (
    create_task,
    detail_path,
    read_detail,
    sampling_path,
    send,
    set_status,
)

pytestmark = pytest.mark.integration


async def _add(browser: Browser, task_id: uuid.UUID, user_id: uuid.UUID, role: str) -> Any:
    return await json_request(
        browser, "POST", memberships_path(task_id), {"userId": str(user_id), "taskRole": role}
    )


async def _status(browser: Browser, task_id: uuid.UUID, member: Any, status: str) -> Any:
    return await json_request(browser, "PUT", status_path(task_id, member), {"status": status})


async def _stored(db: AsyncSession, membership_id: uuid.UUID) -> str:
    await db.rollback()
    status = await db.scalar(
        select(TaskMembership.membership_status).where(TaskMembership.id == membership_id)
    )
    assert status is not None
    return status


async def test_adding_an_account_makes_an_active_member(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 加入後成員清單更新."""
    leader, task_id = await create_task(client, account_db)
    ann = await add_user(account_db, email="ann@example.com", name="Ann")

    response = await _add(leader, task_id, ann.id, "reviewer")

    assert response.status_code == 201, response.text
    data = response.json()["data"]
    assert (data["kind"], data["name"], data["email"], data["taskRole"], data["status"]) == (
        "membership",
        "Ann",
        "ann@example.com",
        "reviewer",
        "active",
    )
    assert data["reviewLoad"] == {"assigned": 0, "pending": 0, "completed": 0}
    assert data["lastActiveLeader"] is False
    assert await _stored(account_db, uuid.UUID(data["id"])) == "active"
    listed = (await overview(leader, task_id))["members"]["items"]
    assert [item["id"] for item in listed][1] == data["id"]


async def test_adding_the_same_role_twice_is_a_duplicate(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    held = await add_member(account_db, task_id, "Ann", "annotator", "disabled")

    again = await _add(leader, task_id, held.user_id, "annotator")
    other = await _add(leader, task_id, held.user_id, "reviewer")

    assert_error(again, 409, "TASK_MEMBER_DUPLICATE")
    assert other.status_code == 201, other.text


@pytest.mark.parametrize("state", ["missing", "disabled", "deleted"])
async def test_an_account_that_cannot_join_is_refused_without_its_id(
    client: httpx.AsyncClient, account_db: AsyncSession, state: str
) -> None:
    leader, task_id = await create_task(client, account_db)
    if state == "missing":
        user_id = uuid.uuid4()
    else:
        user = await add_user(
            account_db,
            email="x@example.com",
            is_active=False,
            anonymized=state == "deleted",
        )
        user_id = user.id

    response = await _add(leader, task_id, user_id, "annotator")

    assert_error(response, 409, "TASK_MEMBER_ACCOUNT_UNAVAILABLE")
    assert str(user_id) not in response.text


async def test_a_second_project_leader_cannot_be_added(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    ann = await add_user(account_db, email="ann@example.com")

    response = await _add(leader, task_id, ann.id, "project_leader")

    assert_status(response, 422, "VALIDATION_FAILED")


async def test_adding_settles_the_same_emails_invitation_for_that_role_only(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    ann = await add_user(account_db, email="ann@example.com")
    inviter = await user_id_of(account_db, "leader@example.com")
    await add_invitation(account_db, task_id, "ann@example.com", "annotator", inviter)
    kept = await add_invitation(account_db, task_id, "ann@example.com", "reviewer", inviter)

    assert (await _add(leader, task_id, ann.id, "annotator")).status_code == 201

    await account_db.rollback()
    left = (await account_db.scalars(select(TaskMemberInvitation.id))).all()
    assert left == [kept.id]


async def test_a_member_change_moves_the_settings_revision_on(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Clarification Q6: a settings save with the revision read before is a conflict."""
    leader, task_id = await create_task(client, account_db)
    before = await read_detail(leader, task_id)
    ann = await add_user(account_db, email="ann@example.com")
    assert (await _add(leader, task_id, ann.id, "annotator")).status_code == 201

    response = await send(
        leader,
        "PUT",
        sampling_path(task_id),
        {
            "revision": before["revision"],
            "samplingValue": 20,
            "minAnnotators": 2,
            "isolationEnabled": True,
            "agreementThresholds": [],
        },
    )

    assert_error(response, 409, "TASK_SETTINGS_CONFLICT")


async def test_disabling_and_removing_act_on_one_row_only(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 停用只作用在那一列; 移除只作用在那一列."""
    leader, task_id = await create_task(client, account_db)
    annotator = await add_member(account_db, task_id, "Ann", "annotator")
    reviewer_id = uuid.uuid4()
    account_db.add(
        TaskMembership(
            id=reviewer_id,
            task_id=task_id,
            user_id=annotator.user_id,
            task_role="reviewer",
            membership_status="active",
        )
    )
    await account_db.commit()
    annotator_id = annotator.id

    disabled = await _status(leader, task_id, annotator_id, "disabled")
    enabled = await _status(leader, task_id, annotator_id, "active")
    removed = await json_request(leader, "DELETE", membership_path(task_id, annotator_id))

    assert disabled.status_code == 200 and disabled.json()["data"]["status"] == "disabled"
    assert enabled.json()["data"]["status"] == "active"
    assert removed.status_code == 204 and removed.content == b""
    assert removed.headers["Cache-Control"] == "private, no-store"
    assert await _stored(account_db, annotator_id) == "removed"
    assert await _stored(account_db, reviewer_id) == "active"
    ids = [item["id"] for item in (await overview(leader, task_id))["members"]["items"]]
    assert str(annotator_id) not in ids and str(reviewer_id) in ids


async def test_setting_the_current_status_writes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    member = await add_member(account_db, task_id, "Ann")
    before = await read_detail(leader, task_id)

    response = await _status(leader, task_id, member.id, "active")

    assert response.status_code == 200 and response.json()["data"]["status"] == "active"
    assert (await read_detail(leader, task_id))["revision"] == before["revision"]


async def test_a_removed_or_unknown_row_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    gone = await add_member(account_db, task_id, "Ann", status="removed")
    other_task_member = await add_member(
        account_db, (await create_task(client, account_db, "o@example.com"))[1], "Bob"
    )

    for target in (gone.id, uuid.uuid4(), other_task_member.id, "abc"):
        assert_status(await _status(leader, task_id, target, "disabled"), 404, "NOT_FOUND")
        assert_status(
            await json_request(leader, "DELETE", membership_path(task_id, target)), 404, "NOT_FOUND"
        )


async def test_removed_is_not_a_status_a_leader_can_set(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    member = await add_member(account_db, task_id, "Ann")

    response = await _status(leader, task_id, member.id, "removed")

    assert_status(response, 422, "VALIDATION_FAILED")
    assert await _stored(account_db, member.id) == "active"


async def _leader_id(db: AsyncSession, task_id: uuid.UUID) -> uuid.UUID:
    await db.rollback()
    found = await db.scalar(
        select(TaskMembership.id).where(
            TaskMembership.task_id == task_id, TaskMembership.task_role == "project_leader"
        )
    )
    assert found is not None
    return found


async def test_the_last_active_leader_cannot_be_disabled_or_removed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 最後一位專案負責人不能停用或移除."""
    leader, task_id = await create_task(client, account_db)
    own = await _leader_id(account_db, task_id)

    disabled = await _status(leader, task_id, own, "disabled")
    removed = await json_request(leader, "DELETE", membership_path(task_id, own))

    assert_error(disabled, 409, "TASK_LAST_LEADER")
    assert_error(removed, 409, "TASK_LAST_LEADER")
    assert await _stored(account_db, own) == "active"


@pytest.mark.parametrize(
    "status",
    ["dry_run_in_progress", "waiting_iaa_confirmation", "official_run_in_progress", "completed"],
)
async def test_members_change_in_every_status_of_an_open_task(
    client: httpx.AsyncClient, account_db: AsyncSession, status: TaskStatus
) -> None:
    leader, task_id = await create_task(client, account_db)
    member = await add_member(account_db, task_id, "Ann")
    await set_status(account_db, task_id, status)

    assert (await _status(leader, task_id, member.id, "disabled")).status_code == 200
    assert (
        await json_request(leader, "DELETE", membership_path(task_id, member.id))
    ).status_code == 204


async def test_a_lapsed_membership_loses_the_task_but_not_another_role(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The server half of 06-02-S43 失效的成員身分被拒絕."""
    leader, task_id = await create_task(client, account_db)
    _, other_id = await create_task(client, account_db, "o@example.com")
    member = await sign_in(
        client, account_db, "m@example.com", Role(task_id, "reviewer"), Role(other_id, "reviewer")
    )
    member_id = await account_db.scalar(
        select(TaskMembership.id).where(
            TaskMembership.task_id == task_id,
            TaskMembership.user_id == await user_id_of(account_db, "m@example.com"),
        )
    )
    assert (await member.request("GET", detail_path(task_id))).status_code == 200

    assert (await _status(leader, task_id, member_id, "disabled")).status_code == 200
    for path in (f"/api/v1/tasks/{task_id}", detail_path(task_id)):
        assert_status(await member.request("GET", path), 404, "NOT_FOUND")
    assert (await member.request("GET", detail_path(other_id))).status_code == 200

    assert (await _status(leader, task_id, member_id, "active")).status_code == 200
    assert (
        await json_request(leader, "DELETE", membership_path(task_id, member_id))
    ).status_code == 204
    assert_status(await member.request("GET", detail_path(task_id)), 404, "NOT_FOUND")


async def test_two_concurrent_changes_never_leave_the_task_without_a_leader(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The task row lock serializes member changes (design D7)."""
    leader, task_id = await create_task(client, account_db)
    own = await _leader_id(account_db, task_id)
    second = await add_member(account_db, task_id, "Zed", "project_leader")

    responses = await asyncio.gather(
        _status(leader, task_id, own, "disabled"),
        _status(leader, task_id, second.id, "disabled"),
    )

    assert sorted(r.status_code for r in responses)[0] == 200
    assert [r.status_code for r in responses].count(200) == 1
    await account_db.rollback()
    active = await account_db.scalar(
        select(func.count())
        .select_from(TaskMembership)
        .where(
            TaskMembership.task_id == task_id,
            TaskMembership.task_role == "project_leader",
            TaskMembership.membership_status == "active",
        )
    )
    assert active == 1
