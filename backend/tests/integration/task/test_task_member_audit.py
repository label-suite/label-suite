"""The audit records of adding, disabling, enabling and removing a member (spec task-members
"成員異動各寫一筆稽核事件", "不算成員異動的事不寫稽核事件"; design D1 to D4).

Every real change writes exactly one record in its own transaction: the project leader who did
it, the task, the membership, and the member's account and role by identifier. What a change
brings with it (a settled invitation, released work, a roster row) writes none, and neither
does a change that was refused or changed nothing.
"""

import uuid

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.core.permissions import TaskRole
from app.modules.task.models import TaskMembership, TaskReviewerRosterMember
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.annotation_work import add_record, add_run, add_slot, slot
from tests.support.browser import Browser
from tests.support.member_audit import audit_events
from tests.support.profile import assert_error
from tests.support.task_authz import assert_status
from tests.support.task_list import user_id_of
from tests.support.task_members import (
    add_invitation,
    add_member,
    json_request,
    membership_path,
    memberships_path,
    status_path,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration


async def _add(
    leader: Browser, task_id: uuid.UUID, user_id: uuid.UUID, role: TaskRole = "annotator"
) -> httpx.Response:
    body = {"userId": str(user_id), "taskRole": role}
    return await json_request(leader, "POST", memberships_path(task_id), body)


async def _set(
    leader: Browser, task_id: uuid.UUID, membership_id: uuid.UUID, status: str
) -> httpx.Response:
    path = status_path(task_id, membership_id)
    return await json_request(leader, "PUT", path, {"status": status})


async def _remove(leader: Browser, task_id: uuid.UUID, membership_id: uuid.UUID) -> httpx.Response:
    return await json_request(leader, "DELETE", membership_path(task_id, membership_id))


async def _changed_at(db: AsyncSession, membership_id: uuid.UUID) -> object:
    await db.commit()
    return await db.scalar(
        select(TaskMembership.updated_at).where(TaskMembership.id == membership_id)
    )


async def test_each_member_change_writes_one_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S410] (1) added by search, (3) disabled, (4) enabled again, (5) removed."""
    leader, task_id = await create_task(audit_client, audit_db)
    leader_id = await user_id_of(audit_db, "leader@example.com")
    member = await add_user(audit_db, email="ming@example.com", name="Ming")
    seen: list[AuditEvent] = []

    async def next_event() -> AuditEvent:
        """Return the one record written since the last call."""
        (event,) = (await audit_events(audit_db))[len(seen) :]
        seen.append(event)
        return event

    added = await _add(leader, task_id, member.id)
    assert added.status_code == 201, added.text
    membership_id = uuid.UUID(added.json()["data"]["id"])

    def check(event: AuditEvent, action: str, changed_at: object) -> None:
        assert event.action == action
        assert (event.actor_user_id, event.actor_role) == (leader_id, "user")
        assert event.task_id == task_id
        assert (event.target_type, event.target_id) == ("task_membership", str(membership_id))
        assert event.payload_summary == {
            "changes": {},
            "details": {"user_id": str(member.id), "task_role": "annotator"},
        }
        assert event.pii_values is None
        assert event.occurred_at == changed_at

    check(await next_event(), "member.added", await _changed_at(audit_db, membership_id))
    assert (await _set(leader, task_id, membership_id, "disabled")).status_code == 200
    check(await next_event(), "member.deactivated", await _changed_at(audit_db, membership_id))
    assert (await _set(leader, task_id, membership_id, "active")).status_code == 200
    check(await next_event(), "member.activated", await _changed_at(audit_db, membership_id))
    assert (await _remove(leader, task_id, membership_id)).status_code == 204
    check(await next_event(), "member.removed", await _changed_at(audit_db, membership_id))


async def test_only_the_changed_role_of_a_person_is_recorded(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S410] Scenario: 同一個人有兩個角色時只寫被異動的那一個."""
    leader, task_id = await create_task(audit_client, audit_db)
    annotator = await add_member(audit_db, task_id, "Ming", "annotator")
    await add_membership(audit_db, task_id=task_id, user_id=annotator.user_id, task_role="reviewer")

    assert (await _set(leader, task_id, annotator.id, "disabled")).status_code == 200

    (event,) = await audit_events(audit_db)
    assert (event.action, event.target_id) == ("member.deactivated", str(annotator.id))
    assert event.payload_summary["details"]["task_role"] == "annotator"


async def test_settling_an_invitation_adds_no_second_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S410] Scenario: 搜尋加入同時結清邀請仍是一筆."""
    leader, task_id = await create_task(audit_client, audit_db)
    member = await add_user(audit_db, email="ming@example.com")
    inviter = await user_id_of(audit_db, "leader@example.com")
    await add_invitation(audit_db, task_id, "ming@example.com", "annotator", inviter)

    assert (await _add(leader, task_id, member.id)).status_code == 201

    assert [event.action for event in await audit_events(audit_db)] == ["member.added"]


async def test_released_work_and_a_roster_row_add_no_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S410] Scenario: 停用與移除退回作業不另寫事件, and a reviewer on the roster."""
    leader, task_id = await create_task(audit_client, audit_db)
    annotator = await add_member(audit_db, task_id, "Ming", "annotator")
    reviewer = await add_member(audit_db, task_id, "Mei", "reviewer")
    annotator_id, reviewer_id = annotator.id, reviewer.id
    audit_db.add(
        TaskReviewerRosterMember(
            task_id=task_id, reviewer_membership_id=reviewer_id, can_arbitrate=False, sort_order=0
        )
    )
    await audit_db.commit()
    run = await add_run(audit_db, task_id)
    slots = [await add_slot(audit_db, run, annotator_id) for _ in range(2)]
    await add_record(audit_db, run, slots[0], annotator_id)

    assert (await _set(leader, task_id, annotator_id, "disabled")).status_code == 200
    assert (await _remove(leader, task_id, annotator_id)).status_code == 204
    assert (await _remove(leader, task_id, reviewer_id)).status_code == 204

    assert [await slot(audit_db, one) for one in slots] == [None, None]
    events = await audit_events(audit_db)
    assert [(event.action, event.target_id) for event in events] == [
        ("member.deactivated", str(annotator_id)),
        ("member.removed", str(annotator_id)),
        ("member.removed", str(reviewer_id)),
    ]
    assert all(set(e.payload_summary["details"]) == {"user_id", "task_role"} for e in events)


async def test_creating_a_task_records_no_member(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S410] Scenario: 建立任務帶進來的專案負責人不寫事件."""
    await create_task(audit_client, audit_db)

    assert await audit_events(audit_db) == []


async def test_a_change_that_changes_nothing_or_is_refused_writes_no_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S411] (6) disabled again; Scenario: 其他不成立的異動也沒有事件."""
    leader, task_id = await create_task(audit_client, audit_db)
    disabled = await add_member(audit_db, task_id, "Ming", status="disabled")
    active = await add_member(audit_db, task_id, "Mei")
    removed = await add_member(audit_db, task_id, "Hua", status="removed")
    gone = await add_user(audit_db, email="gone@example.com", is_active=False)
    own = await audit_db.scalar(
        select(TaskMembership.id).where(
            TaskMembership.task_id == task_id, TaskMembership.task_role == "project_leader"
        )
    )
    assert own is not None

    for membership_id, status in ((disabled.id, "disabled"), (active.id, "active")):
        same = await _set(leader, task_id, membership_id, status)
        assert (same.status_code, same.json()["data"]["status"]) == (200, status)
    assert_status(await _remove(leader, task_id, removed.id), 404, "NOT_FOUND")
    assert_status(await _set(leader, task_id, removed.id, "disabled"), 404, "NOT_FOUND")
    assert_error(await _set(leader, task_id, own, "disabled"), 409, "TASK_LAST_LEADER")
    assert_error(await _remove(leader, task_id, own), 409, "TASK_LAST_LEADER")
    assert_error(await _add(leader, task_id, active.user_id), 409, "TASK_MEMBER_DUPLICATE")
    assert_error(await _add(leader, task_id, gone.id), 409, "TASK_MEMBER_ACCOUNT_UNAVAILABLE")

    assert await audit_events(audit_db) == []
