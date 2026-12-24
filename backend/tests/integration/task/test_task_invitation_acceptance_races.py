"""Accepting an invitation while it is removed or accepted twice (spec task-invitations
"接受邀請只認登入者目前的 Email 且不透露任務"; design D7, D9).

The invitation is read before the task's lock is taken, so a removal committed in between
must not let the acceptance go through: after the lock the invitation is consumed, and an
acceptance that consumed nothing adds no one and is answered as a dead link. Two
acceptances of one code end with one membership and one ``true``.
"""

import asyncio
import uuid
from datetime import datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskMemberInvitation, TaskMembership
from app.modules.task.repository import TaskMemberWriteRepository
from tests.support.browser import Browser
from tests.support.invitations import ACCEPTED, LINK_INVALID, clock_at
from tests.support.member_audit import audit_events
from tests.support.task_list import sign_in, user_id_of
from tests.support.task_lock import WAIT_SECONDS, held_task, start_waiting, touch
from tests.support.task_members import add_invitation, invitation_path, json_request
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

PATH = "/api/v1/task-invitation-acceptances"
CODE = "race-code-123"


async def _setup(
    client: httpx.AsyncClient, db: AsyncSession
) -> tuple[Browser, Browser, uuid.UUID, uuid.UUID]:
    leader, task_id = await create_task(client, db)
    inviter = await user_id_of(db, "leader@example.com")
    invitation = await add_invitation(
        db, task_id, "ann@example.com", "reviewer", inviter, token=CODE
    )
    invitee = await sign_in(client, db, "ann@example.com")
    return leader, invitee, task_id, invitation.id


async def _accept(browser: Browser) -> httpx.Response:
    return await browser.request("POST", PATH, csrf=True, json={"token": CODE})


async def _state(db: AsyncSession, task_id: uuid.UUID) -> tuple[int, int]:
    await db.rollback()
    invitations = await db.scalar(select(func.count()).select_from(TaskMemberInvitation))
    members = await db.scalar(
        select(func.count())
        .select_from(TaskMembership)
        .where(TaskMembership.task_id == task_id, TaskMembership.task_role == "reviewer")
    )
    return invitations or 0, members or 0


async def test_a_removal_committed_before_the_lock_wins(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, invitee, task_id, invitation_id = await _setup(client, account_db)
    original = TaskMemberWriteRepository.lock_task

    async def removed_first(self: Any, *args: Any, **kwargs: Any) -> bool:
        async with migrated_engine.begin() as conn:
            await conn.execute(
                delete(TaskMemberInvitation).where(TaskMemberInvitation.id == invitation_id)
            )
        return await original(self, *args, **kwargs)

    # nosemgrep: label-suite-test-self-mock-object -- T4 race injection, design D7
    monkeypatch.setattr(TaskMemberWriteRepository, "lock_task", removed_first)

    response = await _accept(invitee)

    assert response.status_code == 200, response.text
    assert response.json()["data"] == LINK_INVALID
    assert await _state(account_db, task_id) == (0, 0)


async def test_a_removal_and_an_acceptance_at_once_agree(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, invitee, task_id, invitation_id = await _setup(client, account_db)

    removed, accepted = await asyncio.gather(
        json_request(leader, "DELETE", invitation_path(task_id, invitation_id)),
        _accept(invitee),
    )

    joined = accepted.json()["data"]["accepted"]
    assert (removed.status_code == 204) != joined
    assert await _state(account_db, task_id) == (0, 1 if joined else 0)


async def test_two_acceptances_of_one_code_add_one_member(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    _, invitee, task_id, _ = await _setup(client, account_db)

    first, second = await asyncio.gather(_accept(invitee), _accept(invitee))

    answers = sorted([first.json()["data"]["accepted"], second.json()["data"]["accepted"]])
    assert answers == [False, True]
    assert not first.json()["data"]["linkInvalid"] and not second.json()["data"]["linkInvalid"]
    assert await _state(account_db, task_id) == (0, 1)


@pytest.mark.parametrize("left", [timedelta(0), timedelta(minutes=1)], ids=["expired", "in time"])
async def test_the_moment_the_lock_is_held_decides_and_dates_the_membership(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    left: timedelta,
) -> None:
    """The link still works when it is presented; the wait for the lock takes an hour."""
    _, invitee, task_id, invitation_id = await _setup(audit_client, audit_db)
    invitation = await audit_db.get(TaskMemberInvitation, invitation_id)
    assert invitation is not None
    locked_at = invitation.created_at + timedelta(days=7) - left
    now: list[datetime] = [locked_at - timedelta(hours=1)]

    with clock_at(app, lambda: now[0]):
        async with held_task(migrated_engine, touch(task_id)):
            accepting = await start_waiting(migrated_engine, _accept(invitee))
            now[0] = locked_at
        async with asyncio.timeout(WAIT_SECONDS):
            response = await accepting

    if not left:
        assert response.json()["data"] == LINK_INVALID
        assert await _state(audit_db, task_id) == (1, 0)
        assert await audit_events(audit_db) == []
        return
    assert response.json()["data"] == ACCEPTED
    (event,) = await audit_events(audit_db)
    joined = await audit_db.scalar(
        select(TaskMembership.created_at).where(TaskMembership.task_role == "reviewer")
    )
    assert (joined, event.occurred_at) == (locked_at, locked_at)
