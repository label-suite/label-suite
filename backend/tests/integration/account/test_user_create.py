"""Integration tests for ``createUser`` (spec 06-01, task 4.2).

Through the production app with mail configured; the provider is ``FakeResend`` at the
network boundary, answering ``200`` (sent) or failing (``FAILED``). Sending comes first
and writing second: a mail that cannot go out leaves no account, link or record, and a
link is never in a response. The deployment without mail, the failures after a sent
mail and the messages are in ``test_user_create_paths.py``.
"""

import re

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import AccountPasswordToken, User
from tests.factories.accounts import add_user
from tests.support.mail import PublishSpy
from tests.support.profile import assert_error
from tests.support.resend import FakeResend
from tests.support.users import MANAGED_USER_KEYS, USERS_PATH, admin, audit_rows

pytestmark = pytest.mark.integration

BODY = {"name": "Ann Lin", "email": "Ann@Example.com", "role": "user"}
TOKEN = re.compile(r"#token=([A-Za-z0-9_-]+)")


async def _links(db: AsyncSession) -> list[AccountPasswordToken]:
    result = await db.execute(
        select(AccountPasswordToken).execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def _accounts(db: AsyncSession) -> int:
    return int((await db.execute(select(func.count()).select_from(User))).scalar_one())


async def test_a_new_account_is_created_active_and_its_mail_sent(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """[06-01-S18] The mail goes out; the new account is active and waits for a password."""
    browser, me = await admin(mail_client, audit_db)

    response = await browser.request("POST", USERS_PATH, json=BODY, csrf=True)

    assert response.status_code == 201, response.text
    data = response.json()["data"]
    assert set(data) == {"user", "setupMail"}
    user = data["user"]
    assert set(user) == MANAGED_USER_KEYS
    assert response.headers["Location"] == f"/api/v1/users/{user['id']}"
    assert (user["email"], user["status"], user["role"], data["setupMail"]) == (
        "ann@example.com",
        "active",
        "user",
        "sent",
    )
    assert (user["passwordSetupPending"], user["setupMailUnsent"]) == (True, False)
    assert "token" not in response.text.lower() and "reset-password" not in response.text
    (sent,) = resend.requests
    assert sent.body["to"] == ["ann@example.com"]
    assert sent.body["subject"] == "設定你的 Label Suite 密碼 / Set up your Label Suite password"
    (link,) = await _links(audit_db)
    assert str(link.user_id) == user["id"] and link.purpose == "invite"
    assert link.used_at is None and link.invalidated_at is None
    listed = await browser.request("GET", USERS_PATH)
    assert listed.json()["data"]["items"][0]["id"] == user["id"]
    (row,) = await audit_rows(audit_db, link.user_id)
    assert (row.action, row.actor_user_id, row.actor_role) == ("user.created", me.id, "super_admin")
    assert row.payload_summary == {
        "changes": {
            "name": {"from": None, "to": None},
            "email": {"from": None, "to": None},
            "role": {"from": None, "to": "user"},
            "is_active": {"from": None, "to": True},
        },
        "details": {"delivery": "sent"},
        "pii": {"changes": {"email": ["to"], "name": ["to"]}, "details": []},
    }
    assert row.pii_values == {
        "changes": {"email": {"to": "ann@example.com"}, "name": {"to": "Ann Lin"}},
        "details": {},
    }


async def test_a_name_and_email_at_their_limits_are_stored_in_full(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S24] A 100-character name and a 254-character Email are created in full."""
    browser, _ = await admin(mail_client, audit_db)
    name, email = "名" * 100, f"{'a' * 242}@example.com"
    assert len(email) == 254

    response = await browser.request(
        "POST", USERS_PATH, json={"name": name, "email": email, "role": "super_admin"}, csrf=True
    )

    assert response.status_code == 201, response.text
    listed = await browser.request("GET", USERS_PATH, params={"role": "super_admin"})
    created = next(i for i in listed.json()["data"]["items"] if i["email"] == email)
    assert created["name"] == name


@pytest.mark.parametrize("existing", ["Ann@Example.com", "ann@example.com"])
async def test_an_email_already_held_in_another_case_is_refused_without_a_mail(
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    resend: FakeResend,
    publish: PublishSpy,
    existing: str,
) -> None:
    """[06-01-S26] An Email that differs only in case is refused; nothing is sent."""
    browser, _ = await admin(mail_client, audit_db)
    await add_user(audit_db, email="ann@example.com", is_active=False)

    response = await browser.request(
        "POST", USERS_PATH, json={**BODY, "email": existing}, csrf=True
    )

    assert_error(response, 409, "ACCOUNT_USER_EMAIL_EXISTS")
    assert (resend.requests, publish.calls) == ([], [])
    assert await _accounts(audit_db) == 2
    assert await audit_rows(audit_db) == []


async def test_inviting_an_existing_email_in_capitals_is_blocked(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """[01-05-S31] Inviting User@Example.com when user@example.com exists is blocked."""
    browser, _ = await admin(mail_client, audit_db)
    await add_user(audit_db, email="user@example.com")

    response = await browser.request(
        "POST", USERS_PATH, json={**BODY, "email": "User@Example.com"}, csrf=True
    )

    assert_error(response, 409, "ACCOUNT_USER_EMAIL_EXISTS")
    assert resend.requests == []


@pytest.mark.parametrize("failure", [500, 422, httpx.ConnectError, httpx.ReadTimeout])
async def test_a_mail_that_cannot_go_out_creates_nothing(
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    resend: FakeResend,
    failure: int | type[httpx.TransportError],
) -> None:
    """[06-01-S27] When the mail cannot go out: 503, no account, no link, no record."""
    browser, _ = await admin(mail_client, audit_db)
    resend.script(failure)

    response = await browser.request("POST", USERS_PATH, json=BODY, csrf=True)

    assert_error(response, 503, "ACCOUNT_SETUP_MAIL_FAILED")
    assert len(resend.requests) == 1
    assert await _accounts(audit_db) == 1
    assert await _links(audit_db) == []
    assert await audit_rows(audit_db) == []
    listed = await browser.request("GET", USERS_PATH, params={"q": "ann"})
    assert listed.json()["data"]["items"] == []


@pytest.mark.parametrize(
    "body",
    [
        {"name": "Ann", "role": "user"},
        {**BODY, "name": "x" * 101},
        {**BODY, "email": f"{'a' * 243}@example.com"},
        {**BODY, "email": "not-an-email"},
        {**BODY, "role": "annotator"},
        {"name": "Ann", "email": "ann@example.com"},
        {**BODY, "status": "inactive"},
        {**BODY, "isSeeder": True},
        {**BODY, "password": "Secret123"},
    ],
    ids=[
        "no-email",
        "long-name",
        "long-email",
        "bad-email",
        "bad-role",
        "no-role",
        "status",
        "isSeeder",
        "password",
    ],
)
async def test_an_invalid_body_is_422_and_nothing_is_sent_or_written(
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    resend: FakeResend,
    body: dict[str, object],
) -> None:
    """[06-01-S21][06-01-S22][06-01-S23][06-01-S25] Invalid input: 422, no mail, nothing."""
    browser, _ = await admin(mail_client, audit_db)

    response = await browser.request("POST", USERS_PATH, json=body, csrf=True)

    assert_error(response, 422, "VALIDATION_FAILED")
    assert resend.requests == []
    assert await _accounts(audit_db) == 1


async def test_creating_without_the_csrf_header_is_refused(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    browser, _ = await admin(mail_client, audit_db)

    response = await browser.request("POST", USERS_PATH, json=BODY)

    assert_error(response, 403, "CSRF_FAILED")
    assert resend.requests == []
