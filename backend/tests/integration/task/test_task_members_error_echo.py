"""Member management errors never echo what the caller sent (design D3; Hard Rule 6;
api-contract §共用契約「錯誤外層」).

The canary is planted in values, undeclared keys and path segments; a ``422`` names only
declared fields or containers, and no body carries the canary, an account ID or a
membership ID the caller sent.
"""

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.resend import FakeResend
from tests.support.task_authz import assert_status
from tests.support.task_list import user_id_of
from tests.support.task_members import (
    add_invitation,
    add_member,
    impact_path,
    invitation_path,
    invitations_path,
    membership_path,
    memberships_path,
    resend_path,
    status_path,
)
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration

CANARY = "GOLD-CANARY-6610"


async def test_the_member_writes_never_echo_a_key_value_or_id(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    member = await add_member(account_db, task_id, "Ann")
    stranger = uuid.uuid4()

    responses = {
        "extra": await leader.request(
            "POST",
            memberships_path(task_id),
            csrf=True,
            json={"userId": str(stranger), "taskRole": "annotator", CANARY: 1},
        ),
        "role": await leader.request(
            "POST",
            memberships_path(task_id),
            csrf=True,
            json={"userId": str(stranger), "taskRole": CANARY},
        ),
        "status": await leader.request(
            "PUT", status_path(task_id, member.id), csrf=True, json={"status": CANARY}
        ),
        "unknown": await leader.request(
            "POST",
            memberships_path(task_id),
            csrf=True,
            json={"userId": str(stranger), "taskRole": "annotator"},
        ),
        "path": await leader.request("GET", impact_path(task_id, CANARY)),
        "delete": await leader.request("DELETE", membership_path(task_id, CANARY), csrf=True),
    }

    assert [(e["field"], e["code"]) for e in responses["extra"].json()["errors"]] == [
        ("", "extra_forbidden")
    ]
    for name in ("extra", "role", "status"):
        assert_status(responses[name], 422, "VALIDATION_FAILED")
    assert_status(responses["unknown"], 409, "TASK_MEMBER_ACCOUNT_UNAVAILABLE")
    assert_status(responses["path"], 404, "NOT_FOUND")
    assert_status(responses["delete"], 404, "NOT_FOUND")
    for response in responses.values():
        assert CANARY not in response.text
        assert str(stranger) not in response.text


async def test_the_invitation_never_echoes_the_email_or_a_code(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(client, account_db)
    email = f"{CANARY}-not-an-email"

    malformed = await leader.request(
        "POST", invitations_path(task_id), csrf=True, json={"email": email, "taskRole": "reviewer"}
    )
    too_long = await leader.request(
        "POST",
        invitations_path(task_id),
        csrf=True,
        json={"email": f"{CANARY}@" + "x" * 320, "taskRole": "reviewer"},
    )
    extra = await leader.request(
        "POST",
        invitations_path(task_id),
        csrf=True,
        json={"email": "a@example.com", "taskRole": "reviewer", "token": CANARY},
    )
    path = await leader.request("DELETE", invitation_path(task_id, CANARY), csrf=True)

    body = assert_status(malformed, 400, "TASK_MEMBER_INVALID")
    assert [(e["field"], e["code"]) for e in body["errors"]] == [("email", "invalid_email")]
    assert_status(too_long, 422, "VALIDATION_FAILED")
    assert_status(extra, 422, "VALIDATION_FAILED")
    assert_status(path, 404, "NOT_FOUND")
    for response in (malformed, too_long, extra, path):
        assert CANARY not in response.text


async def test_sending_an_invitation_again_never_echoes_what_it_was_asked_for(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """Neither the path's value nor the invited Email, with a mail service that can fail."""
    leader, task_id = await create_task(mail_client, audit_db)
    inviter = await user_id_of(audit_db, "leader@example.com")
    email = f"{CANARY}@example.com".lower()
    invitation = await add_invitation(audit_db, task_id, email, "reviewer", inviter)
    resend.script(500)
    missing = uuid.uuid4()

    malformed = await leader.request("POST", resend_path(task_id, CANARY), csrf=True)
    unknown = await leader.request("POST", resend_path(task_id, missing), csrf=True)
    not_sent = await leader.request("POST", resend_path(task_id, invitation.id), csrf=True)

    assert_status(malformed, 404, "NOT_FOUND")
    assert_status(unknown, 404, "NOT_FOUND")
    assert_status(not_sent, 503, "TASK_MEMBER_INVITATION_NOT_SENT")
    for response in (malformed, unknown, not_sent):
        assert CANARY.lower() not in response.text.lower()
        assert str(missing) not in response.text and str(invitation.id) not in response.text
