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
from tests.support.member_audit import audit_events
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in
from tests.support.task_lock import held_task, start_waiting, touch
from tests.support.task_members import add_member, json_request, membership_path, status_path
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
