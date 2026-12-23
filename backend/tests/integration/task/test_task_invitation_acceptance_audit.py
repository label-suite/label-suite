"""The audit record of accepting a task invitation (spec task-invitations "接受邀請只認登入者目前的
Email 且不透露任務", task-members "不算成員異動的事不寫稽核事件"; design D3).

The record belongs to the moment someone becomes a member, not to the invitation: the invited
person is the actor, and an invitation that adds no one, was sent or was removed writes none.
"""

import uuid
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.modules.task.models import TaskMemberInvitation, TaskMembership
from tests.support.browser import Browser
from tests.support.failing_writes import failing_commit
from tests.support.invitations import ACCEPTED
from tests.support.member_audit import audit_events, refusing_audit
from tests.support.profile import assert_error
from tests.support.resend import FakeResend
from tests.support.task_list import delete_task, sign_in, user_id_of
from tests.support.task_members import (
    add_invitation,
    add_member,
    invitation_path,
    invitations_path,
    json_request,
    overview,
    resend_path,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

PATH = "/api/v1/task-invitation-acceptances"
CODE = "CANARY-code-123"
INVITED = "canary-mei@example.com"


def _commit_fails(app: FastAPI) -> AbstractContextManager[None]:
    return failing_commit(app.state.engine.sync_engine)


async def _accept(browser: Browser) -> httpx.Response:
    return await browser.request("POST", PATH, csrf=True, json={"token": CODE})


async def _invited(
    client: httpx.AsyncClient, db: AsyncSession
) -> tuple[Browser, uuid.UUID, uuid.UUID]:
    """Return the leader, the task and a pending invitation of ``INVITED`` as a reviewer."""
    leader, task_id = await create_task(client, db)
    inviter = await user_id_of(db, "leader@example.com")
    invitation = await add_invitation(db, task_id, INVITED, "reviewer", inviter, token=CODE)
    return leader, task_id, invitation.id


async def _left(db: AsyncSession) -> tuple[int | None, int | None]:
    """Return how many invitations and reviewers there are, as committed now."""
    await db.commit()
    return (
        await db.scalar(select(func.count()).select_from(TaskMemberInvitation)),
        await db.scalar(
            select(func.count())
            .select_from(TaskMembership)
            .where(TaskMembership.task_role == "reviewer")
        ),
    )


async def test_accepting_an_invitation_writes_one_record_by_the_invited_person(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S410] (2) The project leader who sent the invitation is not in the record."""
    _, task_id, invitation_id = await _invited(audit_client, audit_db)
    invitee = await sign_in(audit_client, audit_db, INVITED)
    invitee_id = await user_id_of(audit_db, INVITED)

    response = await _accept(invitee)

    assert response.json()["data"] == ACCEPTED
    (event,) = await audit_events(audit_db)
    member = await audit_db.scalar(
        select(TaskMembership).where(TaskMembership.user_id == invitee_id)
    )
    assert member is not None
    assert (event.action, event.task_id) == ("member.added", task_id)
    assert (event.actor_user_id, event.actor_role) == (invitee_id, "user")
    assert (event.target_type, event.target_id) == ("task_membership", str(member.id))
    assert event.payload_summary == {
        "changes": {},
        "details": {"user_id": str(invitee_id), "task_role": "reviewer"},
    }
    assert event.pii_values is None
    assert event.occurred_at == member.created_at
    leader_id = await user_id_of(audit_db, "leader@example.com")
    row = str({c.name: getattr(event, c.name) for c in event.__table__.columns})
    for left_out in (str(leader_id), str(invitation_id), CODE, INVITED):
        assert left_out not in row


@pytest.mark.parametrize(
    "why", ["other email", "removed", "archived", "already a member", "expired"]
)
async def test_an_acceptance_that_adds_no_one_writes_no_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, why: str
) -> None:
    """[03-03-S411] Scenario: 沒有新增成員就沒有事件, and (3): expiring writes no record."""
    leader, task_id, invitation_id = await _invited(audit_client, audit_db)
    if why == "expired":
        await audit_db.execute(
            update(TaskMemberInvitation).values(created_at=utc_now() - timedelta(days=7))
        )
        await audit_db.commit()
        listed = (await overview(leader, task_id))["members"]["items"]
        assert [row["status"] for row in listed] == ["active", "invitation_expired"]
    archived = ["task.archived"] if why == "archived" else []
    if why == "removed":
        gone = await json_request(leader, "DELETE", invitation_path(task_id, invitation_id))
        assert gone.status_code == 204, gone.text
    if why == "archived":
        assert (await delete_task(leader, task_id)).status_code == 204
    if why == "already a member":
        await add_member(audit_db, task_id, "Mei", "reviewer", email=INVITED)
        invitee = Browser(audit_client)
        assert (await invitee.sign_in(INVITED)).status_code == 201
    else:
        email = "other@example.com" if why == "other email" else INVITED
        invitee = await sign_in(audit_client, audit_db, email)

    response = await _accept(invitee)

    assert response.status_code == 200, response.text
    assert response.json()["data"] == {
        "accepted": why == "already a member",
        "linkInvalid": why in ("removed", "archived", "expired"),
    }
    assert [event.action for event in await audit_events(audit_db)] == archived


async def test_sending_sending_again_and_removing_an_invitation_write_no_record(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """[03-03-S411] (1), (2) and (4)."""
    leader, task_id = await create_task(mail_client, audit_db)
    body = {"email": INVITED, "taskRole": "reviewer"}

    sent = await json_request(leader, "POST", invitations_path(task_id), body)
    assert sent.status_code == 201, sent.text
    invitation_id = sent.json()["data"]["id"]
    again = await json_request(leader, "POST", resend_path(task_id, invitation_id))
    assert again.status_code == 201, again.text
    assert await audit_events(audit_db) == []
    invitation = invitation_path(task_id, invitation_id)
    assert (await json_request(leader, "DELETE", invitation)).status_code == 204

    assert await audit_events(audit_db) == []


@pytest.mark.parametrize("failure", [refusing_audit, _commit_fails], ids=["refused", "commit"])
async def test_an_acceptance_that_cannot_be_recorded_does_not_happen(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    failure: Callable[[FastAPI], AbstractContextManager[None]],
) -> None:
    """[03-03-S412] Scenario: 受邀者接受時稽核事件寫不成; accepting again later succeeds."""
    await _invited(audit_client, audit_db)
    invitee = await sign_in(audit_client, audit_db, INVITED)

    with failure(app):
        response = await _accept(invitee)

    assert_error(response, 500, "INTERNAL_ERROR")
    assert "canary" not in response.text.lower()
    assert await _left(audit_db) == (1, 0)
    assert await audit_events(audit_db) == []
    assert (await _accept(invitee)).json()["data"] == ACCEPTED
    assert await _left(audit_db) == (0, 1)
    assert [event.action for event in await audit_events(audit_db)] == ["member.added"]
