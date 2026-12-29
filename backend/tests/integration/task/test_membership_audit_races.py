"""Member changes at the same moment and their audit records (spec task-members
"稽核事件寫不成時成員不變", task-invitations "接受邀請只認登入者目前的 Email 且不透露任務";
design D2).

A record is written only for a change seen after the task's lock was taken, so two requests
that want the same change leave one record. ``held_task`` holds the task until the requests
stand at its lock.
"""

import asyncio
import uuid
from collections.abc import Coroutine
from dataclasses import dataclass
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskMembership
from tests.support.browser import Browser
from tests.support.invitations import ACCEPTED, NOTHING_TO_SAY
from tests.support.member_audit import audit_events
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in, user_id_of
from tests.support.task_lock import held_task, start_waiting, touch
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

type Sending = Coroutine[Any, Any, httpx.Response]


@dataclass(frozen=True)
class Scene:
    """A task with two project leaders and an active annotator."""

    task_id: uuid.UUID
    leaders: tuple[Browser, Browser]
    member: uuid.UUID

    def disable(self, leader: int) -> Sending:
        """Return one leader's request that disables the annotator."""
        path = status_path(self.task_id, self.member)
        return json_request(self.leaders[leader], "PUT", path, {"status": "disabled"})

    def remove(self, leader: int) -> Sending:
        """Return one leader's request that removes the annotator."""
        path = membership_path(self.task_id, self.member)
        return json_request(self.leaders[leader], "DELETE", path)


async def _scene(client: httpx.AsyncClient, db: AsyncSession) -> Scene:
    leader, task_id = await create_task(client, db)
    second = await sign_in(client, db, "second@example.com", Role(task_id, "project_leader"))
    member = (await add_member(db, task_id, "Ming")).id
    return Scene(task_id, (leader, second), member)


async def _status(db: AsyncSession, membership_id: uuid.UUID) -> str | None:
    await db.commit()
    return await db.scalar(
        select(TaskMembership.membership_status).where(TaskMembership.id == membership_id)
    )


async def _actions(db: AsyncSession) -> list[str]:
    return [event.action for event in await audit_events(db)]


async def test_two_leaders_disabling_one_member_leave_one_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """[03-03-S410] Scenario: 同時停用同一個人只有一筆事件."""
    scene = await _scene(audit_client, audit_db)

    async with held_task(migrated_engine, touch(scene.task_id)):
        one = await start_waiting(migrated_engine, scene.disable(0))
        other = await start_waiting(migrated_engine, scene.disable(1))
    responses = await asyncio.gather(one, other)

    assert [response.status_code for response in responses] == [200, 200]
    assert await _status(audit_db, scene.member) == "disabled"
    assert await _actions(audit_db) == ["member.deactivated"]


async def test_disabling_and_removing_at_once_leave_the_records_of_what_happened(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """[03-03-S410] Scenario: 同時停用與移除同一個人, whichever gets the lock first."""
    scene = await _scene(audit_client, audit_db)

    async with held_task(migrated_engine, touch(scene.task_id)):
        disabling = await start_waiting(migrated_engine, scene.disable(0))
        removing = await start_waiting(migrated_engine, scene.remove(1))
    disabled, removed = await asyncio.gather(disabling, removing)

    assert removed.status_code == 204, removed.text
    assert await _status(audit_db, scene.member) == "removed"
    if disabled.status_code == 200:
        assert await _actions(audit_db) == ["member.deactivated", "member.removed"]
    else:
        assert_status(disabled, 404, "NOT_FOUND")
        assert await _actions(audit_db) == ["member.removed"]


@pytest.mark.parametrize("first", ["disable", "remove"])
async def test_each_order_of_disabling_and_removing_leaves_its_own_records(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, first: str
) -> None:
    """[03-03-S410] Scenario: 同時停用與移除同一個人, each order once with a known winner."""
    scene = await _scene(audit_client, audit_db)

    if first == "disable":
        assert (await scene.disable(0)).status_code == 200
        assert (await scene.remove(1)).status_code == 204
        expected = ["member.deactivated", "member.removed"]
    else:
        assert (await scene.remove(1)).status_code == 204
        assert_status(await scene.disable(0), 404, "NOT_FOUND")
        expected = ["member.removed"]

    assert await _status(audit_db, scene.member) == "removed"
    assert await _actions(audit_db) == expected


CODE = "CANARY-code-456"
INVITED = "mei@example.com"


@dataclass(frozen=True)
class Invitation:
    """A task with a pending invitation of someone who has an account."""

    task_id: uuid.UUID
    leader: Browser
    invitee: Browser
    invitee_id: uuid.UUID

    def accept(self) -> Sending:
        """Return the invited person's acceptance."""
        path = "/api/v1/task-invitation-acceptances"
        return self.invitee.request("POST", path, csrf=True, json={"token": CODE})

    def add(self) -> Sending:
        """Return the project leader's request that adds the same person in the same role."""
        body = {"userId": str(self.invitee_id), "taskRole": "reviewer"}
        return json_request(self.leader, "POST", memberships_path(self.task_id), body)


async def _invitation(client: httpx.AsyncClient, db: AsyncSession) -> Invitation:
    leader, task_id = await create_task(client, db)
    inviter = await user_id_of(db, "leader@example.com")
    await add_invitation(db, task_id, INVITED, "reviewer", inviter, token=CODE)
    invitee = await sign_in(client, db, INVITED)
    return Invitation(task_id, leader, invitee, await user_id_of(db, INVITED))


async def _assert_joined_once(db: AsyncSession, scene: Invitation) -> None:
    """One membership of the invited person, and the one record of it."""
    (event,) = await audit_events(db)
    members = await db.scalars(
        select(TaskMembership.id).where(TaskMembership.user_id == scene.invitee_id)
    )
    assert (event.action, event.target_id) == ("member.added", str(members.one()))


async def test_accepting_and_adding_at_once_add_one_member_with_one_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """[03-03-S410] Scenario: 同時接受與搜尋加入同一個人只有一筆事件."""
    scene = await _invitation(audit_client, audit_db)

    async with held_task(migrated_engine, touch(scene.task_id)):
        accepting = await start_waiting(migrated_engine, scene.accept())
        adding = await start_waiting(migrated_engine, scene.add())
    accepted, added = await asyncio.gather(accepting, adding)

    joined = accepted.json()["data"]["accepted"]
    assert (accepted.status_code, added.status_code) == (200, 409 if joined else 201)
    assert accepted.json()["data"]["linkInvalid"] is False
    await _assert_joined_once(audit_db, scene)


@pytest.mark.parametrize("first", ["add", "accept"])
async def test_each_order_of_accepting_and_adding_has_its_own_answer(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, first: str
) -> None:
    """[03-03-S410] The same scenario, each order once with a known winner."""
    scene = await _invitation(audit_client, audit_db)

    if first == "add":
        assert (await scene.add()).status_code == 201
        assert (await scene.accept()).json()["data"] == NOTHING_TO_SAY
    else:
        assert (await scene.accept()).json()["data"] == ACCEPTED
        assert_status(await scene.add(), 409, "TASK_MEMBER_DUPLICATE")

    await _assert_joined_once(audit_db, scene)


async def test_accepting_twice_at_once_leaves_one_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """[03-03-S410] (2) A double click on the invitation adds one member."""
    scene = await _invitation(audit_client, audit_db)

    async with held_task(migrated_engine, touch(scene.task_id)):
        one = await start_waiting(migrated_engine, scene.accept())
        other = await start_waiting(migrated_engine, scene.accept())
    responses = await asyncio.gather(one, other)

    answers = sorted(response.json()["data"]["accepted"] for response in responses)
    assert answers == [False, True]
    await _assert_joined_once(audit_db, scene)
