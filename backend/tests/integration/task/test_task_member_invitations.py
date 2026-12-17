"""Inviting an Email to a task and removing the invitation (spec task-invitations "寄出邀請只在
寄出之後記下", "重複的邀請被擋", "沒有寄信服務時不能邀請", "移除邀請讓連結失效";
api-contract §createTaskMemberInvitation, §deleteTaskMemberInvitation; design D9).

The checks run first and write nothing; the mail is sent once, with no transaction open;
only a mail that went out records the invitation. The link code is never in a response,
and the mail carries nothing of the task but its name and the role.
"""

import hashlib
import re
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskMemberInvitation
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.resend import FakeResend
from tests.support.task_authz import assert_status
from tests.support.task_list import user_id_of
from tests.support.task_members import (
    add_invitation,
    add_member,
    invitation_path,
    invitations_path,
    json_request,
    overview,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

CANARY = "GOLD-CANARY-6610"
CODE = re.compile(r"taskInvitation=([A-Za-z0-9_-]+)")


async def _invite(browser: Browser, task_id: uuid.UUID, email: str, role: str) -> Any:
    return await json_request(
        browser, "POST", invitations_path(task_id), {"email": email, "taskRole": role}
    )


async def _count(db: AsyncSession) -> int:
    await db.rollback()
    return (await db.scalar(select(func.count()).select_from(TaskMemberInvitation))) or 0


async def test_a_sent_invitation_is_recorded_and_listed(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """Scenario: 邀請成功顯示邀請中."""
    leader, task_id = await create_task(
        mail_client, audit_db, name="Canary task", reviewerGuidelineText=f"Grade by {CANARY}"
    )

    response = await _invite(leader, task_id, "  New.One@Example.com ", "annotator")

    assert response.status_code == 201, response.text
    data = response.json()["data"]
    assert {k: data[k] for k in ("kind", "name", "email", "taskRole", "status")} == {
        "kind": "invitation",
        "name": None,
        "email": "new.one@example.com",
        "taskRole": "annotator",
        "status": "invited",
    }
    assert (data["reviewLoad"], data["lastActiveLeader"]) == (None, False)
    (sent,) = resend.requests
    assert sent.body["to"] == ["new.one@example.com"]
    assert "Canary task" in sent.body["subject"]
    found = CODE.search(sent.body["text"])
    assert found is not None
    code = found.group(1)
    assert "/account/login?taskInvitation=" in sent.body["text"]
    assert code not in response.text
    assert CANARY not in str(sent.body)
    await audit_db.rollback()
    stored = await audit_db.scalar(select(TaskMemberInvitation))
    assert stored is not None
    assert stored.token_hash == hashlib.sha256(code.encode()).hexdigest()
    listed = (await overview(leader, task_id))["members"]["items"]
    assert [item["id"] for item in listed if item["kind"] == "invitation"] == [data["id"]]
    assert code not in str(listed)


async def test_a_malformed_email_is_refused_before_any_mail(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """Scenario: 電子郵件格式不對時不寄出."""
    leader, task_id = await create_task(mail_client, audit_db)

    response = await _invite(leader, task_id, "not-an-email", "reviewer")

    body = assert_status(response, 400, "TASK_MEMBER_INVALID")
    assert [(e["field"], e["code"]) for e in body["errors"]] == [("email", "invalid_email")]
    assert "not-an-email" not in response.text
    assert resend.requests == []
    assert await _count(audit_db) == 0


async def test_a_pending_invitation_or_a_holder_of_the_role_is_a_duplicate(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """Scenario: 重複邀請被擋 (another role is not a duplicate)."""
    leader, task_id = await create_task(mail_client, audit_db)
    inviter = await user_id_of(audit_db, "leader@example.com")
    await add_invitation(audit_db, task_id, "ann@example.com", "annotator", inviter)
    await add_member(audit_db, task_id, "Bob", "reviewer", email="bob@example.com")

    pending = await _invite(leader, task_id, "ANN@example.com", "annotator")
    holder = await _invite(leader, task_id, "bob@example.com", "reviewer")
    other_role = await _invite(leader, task_id, "bob@example.com", "annotator")

    assert_error(pending, 409, "TASK_MEMBER_DUPLICATE")
    assert_error(holder, 409, "TASK_MEMBER_DUPLICATE")
    assert other_role.status_code == 201, other_role.text
    assert len(resend.requests) == 1


async def test_a_disabled_account_can_be_invited(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    leader, task_id = await create_task(mail_client, audit_db)
    await add_user(audit_db, email="off@example.com", is_active=False)

    response = await _invite(leader, task_id, "off@example.com", "reviewer")

    assert response.status_code == 201, response.text


async def test_without_a_mail_service_nothing_is_sent_or_written(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有寄信服務時停用電子郵件邀請 (the server half)."""
    leader, task_id = await create_task(client, account_db)

    response = await _invite(leader, task_id, "ann@example.com", "reviewer")

    assert_error(response, 409, "TASK_MEMBER_INVITATION_UNAVAILABLE")
    assert await _count(account_db) == 0


async def test_a_mail_that_did_not_go_out_writes_nothing(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """Scenario: 寄送失敗時不記下邀請."""
    leader, task_id = await create_task(mail_client, audit_db)
    resend.script(500)

    failed = await _invite(leader, task_id, "ann@example.com", "reviewer")
    again = await _invite(leader, task_id, "ann@example.com", "reviewer")

    assert_error(failed, 503, "TASK_MEMBER_INVITATION_NOT_SENT")
    assert again.status_code == 201, again.text
    assert len(resend.requests) == 2
    assert await _count(audit_db) == 1


async def test_removing_an_invitation_deletes_it_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 移除邀請讓連結失效."""
    leader, task_id = await create_task(client, account_db)
    inviter = await user_id_of(account_db, "leader@example.com")
    invitation = await add_invitation(account_db, task_id, "ann@example.com", "reviewer", inviter)
    invitation_id = invitation.id

    removed = await json_request(leader, "DELETE", invitation_path(task_id, invitation_id))
    again = await json_request(leader, "DELETE", invitation_path(task_id, invitation_id))
    malformed = await json_request(leader, "DELETE", invitation_path(task_id, "abc"))

    assert removed.status_code == 204 and removed.content == b""
    assert removed.headers["Cache-Control"] == "private, no-store"
    assert_status(again, 404, "NOT_FOUND")
    assert_status(malformed, 404, "NOT_FOUND")
    assert await _count(account_db) == 0


async def test_another_tasks_invitation_cannot_be_removed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    other_leader, other_id = await create_task(client, account_db, "o@example.com")
    inviter = await user_id_of(account_db, "o@example.com")
    invitation = await add_invitation(account_db, other_id, "ann@example.com", "reviewer", inviter)

    response = await json_request(leader, "DELETE", invitation_path(task_id, invitation.id))

    assert_status(response, 404, "NOT_FOUND")
    assert await _count(account_db) == 1
    assert other_leader is not None
