"""Integration tests for finishing a change of the linked Google account (``google-account-link``).

The production app with Google configured; ``FakeGoogle`` answers at the network boundary
only. A finished change links the account to the new Google account, keeps the local
password, raises the credential version, cancels the pending Email change and ends every
session, this device's included; the old Google account no longer signs in to it and
one-time password links stay usable (system-design §Scenario「更換 Google 帳號後所有裝置重
新登入」). Every test runs on ``audit_db`` because a change writes an audit record.
"""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cookies import OIDC_FLOW_COOKIE
from tests.factories.accounts import PLAIN, add_password_link, add_user, reload_user, sessions_of
from tests.support.browser import SESSION_COOKIES, Browser, cleared
from tests.support.email_change import add_pending, pending_of, verify
from tests.support.google_link import (
    NEW_SUB,
    OLD_SUB,
    change,
    changed,
    direct_change,
    emails_of,
    finish_change,
    google_records,
    google_sign_in,
    linked,
    principal_of,
)
from tests.support.google_oidc import FakeGoogle
from tests.support.profile import assert_error, set_user, signed_in

pytestmark = pytest.mark.integration

EMAIL = "user@example.com"
CHOSEN = "NewPass456"
T0 = datetime(2026, 12, 7, 6, 32, 41, tzinfo=UTC)


async def _profile(browser: Browser) -> dict[str, Any]:
    data: dict[str, Any] = (await browser.request("GET", "/api/v1/current-profile")).json()["data"]
    return data


async def test_01_04_s147_a_change_signs_every_device_out(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S147] 204 with no body, four cookies cleared; A and B are signed out."""
    device_a, user = await linked(google_client, audit_db)
    device_b = Browser(google_client)
    assert (await device_b.sign_in(EMAIL, PLAIN)).status_code == 201
    old_cookies = dict(device_a.cookies)

    response = await changed(device_a, google)

    assert response.status_code == 204
    assert response.content == b""
    assert cleared(response) == {*SESSION_COOKIES, OIDC_FLOW_COOKIE}
    stale = Browser(google_client)
    stale.cookies = old_cookies
    assert_error(await stale.me(), 401, "AUTH_REQUIRED")
    assert_error(await device_b.me(), 401, "AUTH_REQUIRED")
    stored = await reload_user(audit_db, user.id)
    assert (stored.google_subject, stored.google_email) == (NEW_SUB, "new.name@gmail.com")
    assert stored.credential_version == 1


async def test_01_04_s146_the_new_google_account_signs_in(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S146] The new Google account signs in to this account and shows its Email."""
    browser, user = await linked(google_client, audit_db)
    assert (await changed(browser, google)).status_code == 204
    with_new = Browser(google_client)

    response = await google_sign_in(with_new, google)

    assert response.status_code == 201
    assert response.json()["data"]["user"]["id"] == str(user.id)
    profile = await _profile(with_new)
    assert (profile["googleLinked"], profile["googleEmail"]) == (True, "new.name@gmail.com")


async def test_01_04_s148_the_local_password_is_kept(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S148] The original password still signs in and ``hasPassword`` stays true."""
    browser, _ = await linked(google_client, audit_db)
    assert (await changed(browser, google)).status_code == 204
    again = Browser(google_client)

    assert (await again.sign_in(EMAIL, PLAIN)).status_code == 201
    assert (await _profile(again))["hasPassword"] is True


async def test_01_04_s150_a_change_keeps_unused_password_links_usable(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S150] An unused reset link still sets a password after the change."""
    browser, user = await linked(google_client, audit_db)
    raw = await add_password_link(audit_db, user)
    assert (await changed(browser, google)).status_code == 204
    visitor = Browser(google_client)

    check = await visitor.request("POST", "/api/v1/password-link-checks", json={"token": raw})
    redeem = await visitor.request(
        "POST", "/api/v1/password-link-redemptions", json={"token": raw, "password": CHOSEN}
    )

    assert (check.status_code, redeem.status_code) == (200, 200)
    assert (await Browser(google_client).sign_in(EMAIL, CHOSEN)).status_code == 201


async def test_01_04_s163_another_unverified_google_email_still_changes(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S163] A different, unverified Google Email does not stop the change."""
    browser, _ = await linked(google_client, audit_db, email="amy@example.com")

    response = await changed(browser, google, email="amy.work@gmail.com", email_verified=False)

    assert response.status_code == 204
    with_new = Browser(google_client)
    assert (await google_sign_in(with_new, google)).status_code == 201
    assert (await _profile(with_new))["googleEmail"] == "amy.work@gmail.com"


async def test_a_new_google_email_too_long_to_store_shows_only_linked(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec: an Email over 254 characters once normalised is stored as ``null``."""
    browser, _ = await linked(google_client, audit_db)

    response = await changed(browser, google, email="a" * 243 + "@example.com")

    assert response.status_code == 204
    with_new = Browser(google_client)
    assert (await google_sign_in(with_new, google)).status_code == 201
    profile = await _profile(with_new)
    assert (profile["googleLinked"], profile["googleEmail"]) == (True, None)


async def test_01_04_s149_a_change_cancels_the_pending_email_change(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S149] After the change the mailed verification link is unusable."""
    browser, user = await linked(google_client, audit_db)
    token = await add_pending(audit_db, user.id, "new@example.com")

    assert (await changed(browser, google)).status_code == 204

    assert await pending_of(audit_db, user.id) is None
    assert_error(await verify(google_client, token), 400, "ACCOUNT_LINK_UNUSABLE")
    assert (await reload_user(audit_db, user.id)).email == EMAIL


@pytest.mark.parametrize("outcome", ["failed", "same account"])
async def test_a_change_that_does_not_happen_keeps_the_pending_email_change(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle, outcome: str
) -> None:
    """Spec: after a 400 or the 409 for the same account the pending change is still shown."""
    browser, user = await linked(google_client, audit_db)
    await add_pending(audit_db, user.id, "new@example.com")
    shown = (await _profile(browser))["pendingEmailChange"]
    _, state = await change(browser, google)
    if outcome == "failed":
        google.fail_exchange = True
    else:
        google.subject = OLD_SUB

    response = await finish_change(browser, state)

    assert response.status_code == (400 if outcome == "failed" else 409)
    assert shown is not None
    assert (await _profile(browser))["pendingEmailChange"] == shown


async def test_every_session_is_revoked_without_a_sign_out_time(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec ``login-session``: revoked by the change, never recorded as signed out."""
    browser, user = await linked(google_client, audit_db)
    assert (await Browser(google_client).sign_in(EMAIL, PLAIN)).status_code == 201

    assert (await changed(browser, google)).status_code == 204

    sessions = await sessions_of(audit_db, user.id)
    assert len(sessions) == 2
    assert all(s.revoked_at is not None and s.logged_out_at is None for s in sessions)


async def test_01_05_s57_after_a_change_the_password_still_signs_in(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-05-S57] A and B cannot refresh; the Email and original password sign in."""
    device_a, _ = await linked(google_client, audit_db)
    device_b = Browser(google_client)
    assert (await device_b.sign_in(EMAIL, PLAIN)).status_code == 201
    old_cookies = dict(device_a.cookies)

    assert (await changed(device_a, google)).status_code == 204

    stale = Browser(google_client)
    stale.cookies = old_cookies
    for device in (stale, device_b):
        assert_error(await device.me(), 401, "AUTH_REQUIRED")
        assert (await device.refresh()).status_code == 401
    assert (await Browser(google_client).sign_in(EMAIL, PLAIN)).status_code == 201


# --- the audit record --------------------------------------------------------------------


async def test_01_04_s165_a_change_writes_one_changed_record(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S165] One ``user.google_changed``: the account itself, old and new Email."""
    browser, user = await linked(google_client, audit_db)

    assert (await changed(browser, google)).status_code == 204

    (record,) = await google_records(audit_db)
    assert record.action == "user.google_changed"
    assert (record.actor_user_id, record.actor_role) == (user.id, "user")
    assert (record.target_type, record.target_id) == ("user", str(user.id))
    assert emails_of(record) == ("old.name@gmail.com", "new.name@gmail.com")
    assert sorted(record.payload_summary["pii"]["details"]) == [
        "new_google_email",
        "previous_google_email",
    ]


async def test_01_04_s165_the_record_is_dated_when_the_change_finished(
    audit_db: AsyncSession, google: FakeGoogle, tmp_path: Path
) -> None:
    """[01-04-S165] The record's time is the moment the change finished."""
    user = await add_user(audit_db, google_subject=OLD_SUB, role="super_admin")
    google.subject, google.email = NEW_SUB, "new.name@gmail.com"

    notice = await direct_change(
        audit_db, tmp_path, google, principal_of(user.id, user.id, "super_admin"), T0
    )

    (record,) = await google_records(audit_db, user.id)
    assert (record.occurred_at, record.actor_role) == (T0, "super_admin")
    assert (notice.to, notice.new_google_email, notice.changed_at) == (
        EMAIL,
        "new.name@gmail.com",
        T0,
    )


async def test_01_04_s171_with_no_recorded_email_the_previous_one_is_empty(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S171] No Google Email recorded before: the record's previous Email is empty."""
    browser, user = await signed_in(google_client, audit_db, google_subject=OLD_SUB)
    assert (await _profile(browser))["googleEmail"] is None

    assert (await changed(browser, google)).status_code == 204

    (record,) = await google_records(audit_db, user.id)
    assert emails_of(record) == (None, "new.name@gmail.com")


async def test_two_google_accounts_reporting_one_email_still_record_the_change(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec: the same Email before and after is still one ``user.google_changed``."""
    browser, user = await signed_in(google_client, audit_db, google_subject=OLD_SUB)
    await set_user(audit_db, user.id, google_email="amy@example.com")

    assert (await changed(browser, google, email="amy@example.com")).status_code == 204

    (record,) = await google_records(audit_db, user.id)
    assert record.action == "user.google_changed"
    assert emails_of(record) == ("amy@example.com", "amy@example.com")
