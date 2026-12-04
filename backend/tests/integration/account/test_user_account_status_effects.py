"""Integration tests for what a deactivation ends (spec 06-01, task 3.2; 01-05; 01-04).

In the same transaction: every session of the account (none recorded as a logout), the
credential version, open password links and a pending self-service Email change.
Activating again restores none of them. The production app with Google configured
proves that Google sign-in fails too; the revocation and invalidation times are checked
on the service with a fixed clock.
"""

from collections.abc import AsyncIterator
from datetime import UTC, datetime

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import AccountPasswordToken
from app.modules.account.service import SessionService, UserAdminService
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_password_link, add_user, sessions_of
from tests.support.browser import Browser
from tests.support.email_change import add_pending, pending_of, verify
from tests.support.google_oidc import FakeGoogle
from tests.support.profile import assert_error, signed_in
from tests.support.registration import serve
from tests.support.users import admin, user_path

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
INACTIVE = {"status": "inactive"}
REDEMPTIONS = "/api/v1/password-link-redemptions"


@pytest.fixture
async def google_audit_client(
    google_app: FastAPI, audit_db: AsyncSession
) -> AsyncIterator[httpx.AsyncClient]:
    async with serve(google_app) as http:
        yield http


async def _deactivate(browser: Browser, user_id: object) -> None:
    response = await browser.request(
        "PUT", user_path(user_id, "/account-status"), json=INACTIVE, csrf=True
    )
    assert response.status_code == 200, response.text


async def _google_sign_in(browser: Browser, google: FakeGoogle) -> httpx.Response:
    started = await browser.request("GET", "/api/v1/google-authorization")
    assert started.status_code == 200, started.text
    query = google.remember(started.json()["data"]["authorizationUrl"])
    body = {"code": "4/test-code", "state": query["state"]}
    return await browser.request("POST", "/api/v1/google-sessions", json=body)


async def test_every_device_stops_and_no_way_of_signing_in_works(
    google_audit_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-05-S11] Both sessions stop, refresh fails, password and Google sign-in fail."""
    browser, _ = await admin(google_audit_client, audit_db)
    phone, b = await signed_in(
        google_audit_client, audit_db, email="bee@example.com", google_subject="google-sub-1"
    )
    laptop = Browser(google_audit_client)
    assert (await laptop.sign_in("bee@example.com")).status_code == 201

    await _deactivate(browser, b.id)

    for device in (phone, laptop):
        assert_error(await device.me(), 401, "AUTH_REQUIRED")
        assert (await device.refresh()).status_code == 401
    assert (await Browser(google_audit_client).sign_in("bee@example.com")).status_code == 401
    google.email = "bee@example.com"
    refused = await _google_sign_in(Browser(google_audit_client), google)
    assert_error(refused, 401, "ACCOUNT_GOOGLE_REJECTED")


async def test_the_ended_sessions_are_not_recorded_as_logouts(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[01-05-S38] Deactivation ends the sessions with no logout time."""
    browser, _ = await admin(audit_client, audit_db)
    _, b = await signed_in(audit_client, audit_db, email="bee@example.com")

    await _deactivate(browser, b.id)

    (session,) = await sessions_of(audit_db, b.id)
    assert session.revoked_at is not None
    assert session.logged_out_at is None


async def test_a_pending_email_link_stays_unusable_after_activating_again(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email="bee@example.com")
    token = await add_pending(audit_db, b.id, "bee.new@example.com")

    await _deactivate(browser, b.id)
    activated = await browser.request(
        "PUT", user_path(b.id, "/account-status"), json={"status": "active"}, csrf=True
    )

    assert activated.status_code == 200
    assert await pending_of(audit_db, b.id) is None
    assert_error(await verify(audit_client, token), 400, "ACCOUNT_LINK_UNUSABLE")


async def test_deactivation_makes_the_set_password_link_unusable(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    invitee = await add_user(audit_db, email="new@example.com", plain=None)
    token = await add_password_link(audit_db, invitee, purpose="invite")

    await _deactivate(browser, invitee.id)

    redeemed = await audit_client.post(REDEMPTIONS, json={"token": token, "password": "Secret123"})
    assert_error(redeemed, 400, "ACCOUNT_LINK_UNUSABLE")
    result = await audit_db.execute(
        select(AccountPasswordToken.invalidated_at).execution_options(populate_existing=True)
    )
    assert result.scalar_one() is not None


async def test_the_revocation_and_invalidation_times_come_from_the_service_clock(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    actor = await add_user(audit_db, email="admin@example.com", role="super_admin")
    _, b = await signed_in(audit_client, audit_db, email="bee@example.com")
    await add_password_link(audit_db, b, purpose="reset")
    sessions = SessionService(audit_db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    service = UserAdminService(
        audit_db, sessions=sessions, mail_configured=False, clock=lambda: NOW
    )
    principal = Principal(user_id=actor.id, session_id=actor.id, role="super_admin")

    outcome = await service.set_status(principal, b.id, active=False)

    assert outcome.user.status == "inactive"
    (session,) = await sessions_of(audit_db, b.id)
    assert session.revoked_at == NOW
    result = await audit_db.execute(
        select(AccountPasswordToken.invalidated_at).execution_options(populate_existing=True)
    )
    assert result.scalar_one() == NOW
