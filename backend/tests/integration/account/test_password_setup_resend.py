"""Integration tests for ``createPasswordSetupMail`` (spec 06-01, task 4.3).

Through the production app with mail configured (``FakeResend`` at the network
boundary) or without. A resend invalidates the old link, adds a new one and one
``user.setup_mail_resent`` record; a mail that cannot go out changes nothing. Only an
active account with neither a password nor a Google link can get one (Q2, Q5). The
refusals and the failures after a sent mail are in ``test_password_setup_resend_paths.py``.
"""

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tokens import hash_token
from app.modules.account.models import AccountPasswordToken, User
from tests.factories.accounts import add_password_link, add_user
from tests.support.profile import assert_error
from tests.support.resend import FakeResend
from tests.support.users import USERS_PATH, admin, audit_rows, user_path

pytestmark = pytest.mark.integration

CHECKS = "/api/v1/password-link-checks"
UNSENT = "logger=app.mail.unsent_link"


def _mails(user_id: object) -> str:
    return user_path(user_id, "/password-setup-mails")


async def _links(db: AsyncSession) -> list[AccountPasswordToken]:
    result = await db.execute(
        select(AccountPasswordToken)
        .order_by(AccountPasswordToken.created_at)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def _invitee(db: AsyncSession, email: str = "ann@example.com") -> tuple[User, str]:
    user = await add_user(db, email=email, name="Ann", plain=None)
    return user, await add_password_link(db, user, purpose="invite")


async def test_only_an_account_without_a_password_is_waiting_for_a_link(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S44] Only the account without a password is offered a resend."""
    browser, _ = await admin(audit_client, audit_db)
    await _invitee(audit_db)
    await add_user(audit_db, email="bee@example.com")

    listed = await browser.request("GET", USERS_PATH)

    flags = {i["email"]: i["passwordSetupPending"] for i in listed.json()["data"]["items"]}
    assert flags == {"admin@example.com": False, "ann@example.com": True, "bee@example.com": False}


async def test_a_resend_mails_a_new_link_and_records_it(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """[06-01-S45][06-01-S46] The new link is mailed; the old one is invalidated, not used."""
    browser, me = await admin(mail_client, audit_db)
    ann, old = await _invitee(audit_db)

    response = await browser.request("POST", _mails(ann.id), json={}, csrf=True)

    assert response.status_code == 201, response.text
    assert response.json()["data"] == {"setupMail": "sent"}
    assert response.headers["Location"] == f"/api/v1/users/{ann.id}"
    (sent,) = resend.requests
    assert sent.body["to"] == ["ann@example.com"]
    first, second = await _links(audit_db)
    assert first.token_hash == hash_token(old)
    assert first.invalidated_at is not None and first.used_at is None
    assert second.invalidated_at is None and second.purpose == "invite"
    assert_error(await mail_client.post(CHECKS, json={"token": old}), 400, "ACCOUNT_LINK_UNUSABLE")
    new = sent.body["text"].split("#token=", 1)[1].split()[0]
    assert (await mail_client.post(CHECKS, json={"token": new})).status_code == 200
    (row,) = await audit_rows(audit_db, ann.id)
    assert (row.action, row.actor_user_id, row.actor_role) == (
        "user.setup_mail_resent",
        me.id,
        "super_admin",
    )
    assert row.payload_summary == {"changes": {}, "details": {"delivery": "sent"}}


@pytest.mark.parametrize("failure", [503, httpx.ConnectError])
async def test_a_resend_that_cannot_go_out_changes_nothing(
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    resend: FakeResend,
    failure: int | type[httpx.TransportError],
) -> None:
    """[06-01-S47] The mail cannot go out: 503, the old link still works, no record."""
    browser, _ = await admin(mail_client, audit_db)
    ann, old = await _invitee(audit_db)
    resend.script(failure)

    response = await browser.request("POST", _mails(ann.id), json={}, csrf=True)

    assert_error(response, 503, "ACCOUNT_SETUP_MAIL_FAILED")
    (link,) = await _links(audit_db)
    assert link.invalidated_at is None
    checked = await mail_client.post(CHECKS, json={"token": old})
    assert checked.json()["data"] == {"purpose": "invite"}
    assert await audit_rows(audit_db) == []


async def test_without_mail_a_resend_logs_the_new_link_and_records_it(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    """[06-01-S49] No mail service: old link invalidated, new one only in the log, recorded."""
    browser, _ = await admin(audit_client, audit_db)
    ann, old = await _invitee(audit_db)
    capsys.readouterr()

    response = await browser.request("POST", _mails(ann.id), json={}, csrf=True)

    assert response.status_code == 201, response.text
    assert response.json()["data"] == {"setupMail": "not_configured"}
    lines = [line for line in capsys.readouterr().err.splitlines() if UNSENT in line]
    assert len(lines) == 1 and "kind=password_setup" in lines[0]
    new = lines[0].split("#token=", 1)[1].strip()
    assert new not in response.text
    assert_error(await audit_client.post(CHECKS, json={"token": old}), 400, "ACCOUNT_LINK_UNUSABLE")
    assert (await audit_client.post(CHECKS, json={"token": new})).status_code == 200
    (row,) = await audit_rows(audit_db, ann.id)
    assert row.payload_summary["details"] == {"delivery": "not_configured"}


async def test_without_mail_only_active_invitees_are_flagged_as_unsent(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S50] Without mail, only the active account waiting for a link is flagged."""
    browser, _ = await admin(audit_client, audit_db)
    await _invitee(audit_db, "ann@example.com")
    await add_user(audit_db, email="bee@example.com")
    await add_user(audit_db, email="off@example.com", plain=None, is_active=False)
    await add_user(audit_db, email="gee@example.com", plain=None, google_subject="g-1")

    listed = await browser.request("GET", USERS_PATH)

    flags = {
        item["email"]: (item["passwordSetupPending"], item["setupMailUnsent"])
        for item in listed.json()["data"]["items"]
    }
    assert flags == {
        "admin@example.com": (False, False),
        "ann@example.com": (True, True),
        "bee@example.com": (False, False),
        "off@example.com": (True, False),
        "gee@example.com": (False, False),
    }


async def test_a_resend_shows_in_the_history_without_its_link(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    """[06-01-S52] A resend leaves one history entry, and the entry holds no link."""
    browser, me = await admin(audit_client, audit_db, name="Ben Chen")
    ann, _ = await _invitee(audit_db)
    assert (await browser.request("POST", _mails(ann.id), json={}, csrf=True)).status_code == 201
    new = capsys.readouterr().err.split("#token=", 1)[1].split()[0]

    history = await browser.request("GET", user_path(ann.id, "/account-changes"))

    (item,) = history.json()["data"]["items"]
    assert (item["action"], item["changes"]) == ("setupMailResent", [])
    assert item["actor"] == {"id": str(me.id), "name": "Ben Chen", "deletedCode": None}
    for text in (new, "token", "reset-password", "delivery"):
        assert text not in history.text
