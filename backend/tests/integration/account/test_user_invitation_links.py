"""The set-password link an invitee receives (spec 06-01 S19, S28, S29; task 4.2).

The link is read from the mail ``FakeResend`` received, then used through the existing
password-link endpoints. Expiry is checked on the services with a fixed clock: the link
is created at ``NOW`` and checked just before and at ``NOW`` plus 24 hours, with no wait.
"""

import re
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.celery_app import create_celery_app
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.mail import MailService
from app.modules.account.service import (
    LinkUnusableError,
    PasswordLinkService,
    PasswordSetupMailComposer,
    PasswordSetupPolicy,
    SessionService,
    UserInvitationService,
)
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.mail import worker_settings
from tests.support.profile import assert_error
from tests.support.resend import FakeResend
from tests.support.users import USERS_PATH, admin, user_path

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
CHECKS = "/api/v1/password-link-checks"
REDEMPTIONS = "/api/v1/password-link-redemptions"
CHOSEN = "Fresh-Start-9"
BODY = {"name": "Ann Lin", "email": "ann@example.com", "role": "user"}


def _mailed_token(resend: FakeResend) -> str:
    found = re.search(r"#token=([A-Za-z0-9_-]+)", resend.requests[-1].body["text"])
    assert found is not None
    return found.group(1)


async def _invite(browser: Browser) -> str:
    response = await browser.request("POST", USERS_PATH, json=BODY, csrf=True)
    assert response.status_code == 201, response.text
    return str(response.json()["data"]["user"]["id"])


async def test_an_invitee_sets_a_password_in_time_and_signs_in(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """[06-01-S19] Within 24 hours the invitee sets a password and then signs in with it."""
    browser, _ = await admin(mail_client, audit_db)
    user_id = await _invite(browser)
    token = _mailed_token(resend)

    checked = await mail_client.post(CHECKS, json={"token": token})
    redeemed = await mail_client.post(REDEMPTIONS, json={"token": token, "password": CHOSEN})

    assert checked.json()["data"] == {"purpose": "invite"}
    assert redeemed.status_code == 200, redeemed.text
    assert (await Browser(mail_client).sign_in("ann@example.com", CHOSEN)).status_code == 201
    data = (await browser.request("GET", user_path(user_id))).json()["data"]
    assert (data["passwordSetupPending"], data["setupMailUnsent"]) == (False, False)


async def test_a_link_used_once_cannot_be_used_again(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """[06-01-S29] A link already used to set a password is unusable the second time."""
    browser, _ = await admin(mail_client, audit_db)
    await _invite(browser)
    token = _mailed_token(resend)
    first = await mail_client.post(REDEMPTIONS, json={"token": token, "password": CHOSEN})
    assert first.status_code == 200

    again = await mail_client.post(REDEMPTIONS, json={"token": token, "password": "Other-Pass-8"})
    checked = await mail_client.post(CHECKS, json={"token": token})

    assert_error(again, 400, "ACCOUNT_LINK_UNUSABLE")
    assert_error(checked, 400, "ACCOUNT_LINK_UNUSABLE")


async def test_a_link_older_than_24_hours_is_unusable(
    audit_db: AsyncSession, resend: FakeResend, tmp_path: Path
) -> None:
    """[06-01-S28] A link is usable until just before 24 hours and unusable from then on."""
    actor = await add_user(audit_db, email="admin@example.com", role="super_admin")
    settings = worker_settings(tmp_path, configured=True)
    invitations = UserInvitationService(
        audit_db,
        mail=MailService(settings, create_celery_app(settings)),
        composer=PasswordSetupMailComposer(None),
        policy=PasswordSetupPolicy(),
        clock=lambda: NOW,
    )
    principal = Principal(user_id=actor.id, session_id=actor.id, role="super_admin")
    await invitations.create(principal, "Ann Lin", "ann@example.com", "user")
    token = _mailed_token(resend)
    sessions = SessionService(audit_db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    links = PasswordLinkService(audit_db, sessions=sessions)

    in_time = await links.check(token, NOW + timedelta(hours=24) - timedelta(seconds=1))
    assert in_time.purpose == "invite"
    with pytest.raises(LinkUnusableError):
        await links.check(token, NOW + timedelta(hours=24))
    with pytest.raises(LinkUnusableError):
        await links.redeem(token, CHOSEN, NOW + timedelta(hours=25))
