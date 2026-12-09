"""Integration tests for the audit record of linking on Google sign-in (spec ``account-login``).

A Google sign-in that links an account with the same, Google-verified Email writes
exactly one ``user.google_linked`` in the sign-in's transaction, with the account as
actor (its role read from the locked row) and target (system-design D9). Only an account
with no Google link is linked: one already linked to another Google account is refused
with the one rejection and stays exactly as it was. Signing in to an account that is
already linked writes nothing. The time is checked on a directly built
``GoogleLoginService`` with an injected moment; the rest goes through the real routes.
"""

from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.auth import Principal
from app.core.cookies import OIDC_FLOW_COOKIE
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import User
from app.modules.account.service import (
    GoogleFlowResult,
    SessionService,
    SourceInfo,
    UserDeletionService,
)
from app.modules.account.service.google import GoogleLoginService
from app.oidc.google import GoogleIdentity
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import PLAIN, add_user, reload_user
from tests.support.browser import SESSION_COOKIES, Browser, cleared, set_cookies
from tests.support.google_link import emails_of, google_records
from tests.support.google_oidc import FakeGoogle
from tests.support.profile import assert_error, signed_in, turn_off

pytestmark = pytest.mark.integration

AUTHORIZE = "/api/v1/google-authorization"
COMPLETE = "/api/v1/google-sessions"
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
NOW = datetime(2026, 12, 7, 3, 0, tzinfo=UTC)
AMY = "amy@example.com"
REJECTED = (
    "You can't sign in with this Google account. "
    "If you need an account, ask an administrator to invite you."
)


async def _complete(browser: Browser, google: FakeGoogle) -> httpx.Response:
    started = await browser.request("GET", AUTHORIZE)
    query = google.remember(started.json()["data"]["authorizationUrl"])
    return await browser.request("POST", COMPLETE, json={"code": "4/c", "state": query["state"]})


async def test_01_01_s55_linking_on_sign_in_writes_one_linked_record(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-01-S55] A verified Email links an unlinked account and writes one record."""
    user = await add_user(audit_db, email=AMY)
    google.email = AMY
    password_browser = Browser(google_client)
    password_sign_in = await password_browser.sign_in(AMY, PLAIN)
    browser = Browser(google_client)

    response = await _complete(browser, google)

    assert response.status_code == 201
    data = response.json()["data"]
    assert set(data) == set(password_sign_in.json()["data"]) == {"user"}
    assert set(data["user"]) == set(password_sign_in.json()["data"]["user"])
    assert "google" not in response.text.lower()
    (record,) = await google_records(audit_db)
    assert record.action == "user.google_linked"
    assert (record.actor_user_id, record.actor_role) == (user.id, "user")
    assert (record.target_type, record.target_id) == ("user", str(user.id))
    assert emails_of(record) == (None, AMY)
    assert record.payload_summary["pii"]["details"] == ["new_google_email"]


async def test_01_04_s205_a_closed_edit_cell_does_not_stop_the_auto_link(
    google_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    google: FakeGoogle,
    matrix_db: AsyncEngine,
) -> None:
    """[01-04-S205] The edit cell is off: Google sign-in is 201 and links; the profile says so."""
    user = await add_user(audit_db, email=AMY)
    google.email = AMY
    await turn_off(matrix_db, "user", "account.profile.edit")
    browser = Browser(google_client)

    response = await _complete(browser, google)

    assert response.status_code == 201
    assert response.json()["data"]["user"]["id"] == str(user.id)
    profile = await browser.request("GET", "/api/v1/current-profile")
    assert profile.status_code == 200
    data = profile.json()["data"]
    assert (data["googleLinked"], data["canEdit"]) == (True, False)


class _Flow:
    """Stands in for ``GoogleOidcFlow`` once Google has verified the person."""

    async def identify(self, *_: Any, **__: Any) -> GoogleFlowResult:
        identity = GoogleIdentity(subject="google-sub-1", email=AMY, email_verified=True)
        return GoogleFlowResult(
            identity=identity, binding=None, display_email=AMY, recorded_email=AMY
        )


async def test_01_01_s55_the_record_is_dated_at_the_sign_in_and_takes_the_stored_role(
    audit_db: AsyncSession,
) -> None:
    """[01-01-S55] The record's time is the sign-in's moment; the role is the account's."""
    user = await add_user(audit_db, email=AMY, role="super_admin")
    sessions = SessionService(audit_db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    service = GoogleLoginService(audit_db, sessions, _Flow())  # type: ignore[arg-type]
    source = SourceInfo(address="203.0.113.7", user_agent="pytest")

    await service.complete("4/c", "state", "cookie", source, NOW)

    (record,) = await google_records(audit_db, user.id)
    assert (record.occurred_at, record.actor_role) == (NOW, "super_admin")


async def test_01_01_s54_an_account_linked_to_another_google_account_is_not_linked(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-01-S54] Same verified Email, already linked elsewhere: refused, nothing changes."""
    device_a, user = await signed_in(google_client, audit_db, google_subject="google-sub-2")
    google.subject, google.email = "google-sub-1", "user@example.com"

    response = await _complete(Browser(google_client), google)

    assert_error(response, 401, "ACCOUNT_GOOGLE_REJECTED")
    assert not set(SESSION_COOKIES) & set(set_cookies(response))
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    stored = await reload_user(audit_db, user.id)
    assert (stored.google_subject, stored.credential_version) == ("google-sub-2", 0)
    assert (await Browser(google_client).sign_in("user@example.com", PLAIN)).status_code == 201
    assert (await device_a.me()).status_code == 200
    assert await google_records(audit_db) == []


async def test_signing_in_to_an_already_linked_account_writes_no_record(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    await add_user(audit_db, google_subject="google-sub-1")

    assert (await _complete(Browser(google_client), google)).status_code == 201

    assert await google_records(audit_db) == []


async def _prepare(db: AsyncSession, google: FakeGoogle, case: str) -> None:
    """Set up one of the six rejected sign-ins."""
    if case == "no account":
        google.email = "stranger@example.com"
    elif case == "unverified":
        await add_user(db)
        google.email_verified = False
    elif case == "linked but deactivated":
        await add_user(db, google_subject="google-sub-1", is_active=False)
    elif case == "linked account deleted":
        actor = await add_user(db, email="admin@example.com", role="super_admin")
        linked = await add_user(db, google_subject="google-sub-1", is_active=False)
        sessions = SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
        principal = Principal(user_id=actor.id, session_id=actor.id, role="super_admin")
        await UserDeletionService(db, sessions=sessions).delete(principal, linked.id)
    elif case == "same email but deactivated":
        await add_user(db, is_active=False)
    else:
        await add_user(db, google_subject="google-sub-2")


REJECTIONS = [
    "no account",
    "unverified",
    "linked but deactivated",
    "linked account deleted",
    "same email but deactivated",
    "linked to another google account",
]


@pytest.mark.parametrize("case", REJECTIONS)
async def test_every_rejected_sign_in_answers_without_a_reason(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle, case: str
) -> None:
    """The five rejections and an account linked elsewhere give one identical body."""
    await _prepare(audit_db, google, case)

    response = await _complete(Browser(google_client), google)

    body = assert_error(response, 401, "ACCOUNT_GOOGLE_REJECTED")
    assert (body["message"], body["data"], body["errors"]) == (REJECTED, None, None)
    assert "@example.com" not in response.text
    ids = (await audit_db.execute(select(User.id))).scalars()
    assert all(str(user_id) not in response.text for user_id in ids)
    assert await google_records(audit_db) == []
