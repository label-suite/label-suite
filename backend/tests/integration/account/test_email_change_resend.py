"""Integration tests for ``POST /api/v1/email-change-resends`` (spec ``account-email-change``).

The production app with a mail service configured; ``PublishSpy`` catches the mail and
the counts live in the fixture's ``FakeLoginFailureStore``. Time passing is set up by
moving the pending change back in the table (``rewind``), so nothing sleeps. A refused
resend is checked for the mail it did not send, the count it did not take and the link
it left usable.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.tokens import hash_token
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.email_change import (
    PROFILE_LOCATION,
    RESENDS_PATH,
    add_pending,
    email_change_mails,
    mailed_token,
    pending_of,
    resend,
    rewind,
    submit,
)
from tests.support.mail import PublishSpy
from tests.support.profile import assert_error, signed_in, turn_off

pytestmark = pytest.mark.integration

EMAIL = "amy@example.com"
NEW = "new@example.com"
COOLED = timedelta(seconds=61)


def _hits(app: FastAPI) -> int:
    return len(app.state.email_change_limit_store.hits)


def _held(row: Any) -> tuple[str, str, datetime, datetime]:
    return (row.pending_email, row.token_hash, row.expires_at, row.last_sent_at)


async def _pending(
    client: httpx.AsyncClient, db: AsyncSession, publish: PublishSpy
) -> tuple[Browser, Any, str]:
    """Sign Amy in and submit ``NEW``; return the device, the account and the mailed token."""
    browser, user = await signed_in(client, db, email=EMAIL)
    assert (await submit(browser, NEW)).status_code == 201
    return browser, user, mailed_token(publish)


async def test_01_04_s25_a_resend_within_sixty_seconds_is_refused_unmailed(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    """[01-04-S25] Under 60 seconds: 429 COOLDOWN, ``data`` null, no mail, no count."""
    browser, user, token = await _pending(registration_client, account_db, publish)

    response = await resend(browser)

    assert_error(response, 429, "ACCOUNT_EMAIL_CHANGE_COOLDOWN")
    assert "retry-after" not in response.headers
    assert len(email_change_mails(publish)) == 1
    assert _hits(registration_app) == 1
    row = await pending_of(account_db, user.id)
    assert row is not None
    assert row.token_hash == hash_token(token)


async def test_01_04_s25_cooldown_refusals_are_not_counted(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S25] Four submits, six refused resends, then a cooled one: 201, not 429."""
    browser, user = await signed_in(registration_client, account_db, email=EMAIL)
    for index in range(4):
        assert (await submit(browser, f"n{index}@example.com")).status_code == 201
    for _ in range(6):
        assert_error(await resend(browser), 429, "ACCOUNT_EMAIL_CHANGE_COOLDOWN")
    await rewind(account_db, user.id, COOLED)

    response = await resend(browser)

    assert response.status_code == 201
    assert len(email_change_mails(publish)) == 5


async def test_01_04_s30_s80_a_cooled_resend_mails_a_new_link_and_ends_the_old(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S30][01-04-S80] 201 with the same Email and 60; a new link; the old hash gone."""
    browser, user, first = await _pending(registration_client, account_db, publish)
    await rewind(account_db, user.id, COOLED)

    response = await resend(browser)

    assert response.status_code == 201, response.text
    assert response.headers["location"] == PROFILE_LOCATION
    assert response.json()["data"] == {"email": NEW, "resendAvailableInSeconds": 60}
    mails = email_change_mails(publish)
    assert [m.to for m in mails] == [NEW, NEW]
    second = mailed_token(publish)
    assert second != first
    row = await pending_of(account_db, user.id)
    assert row is not None
    assert row.token_hash == hash_token(second)
    assert row.token_hash != hash_token(first)


async def test_01_04_s81_the_new_link_lasts_thirty_minutes_from_the_resend(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S81] Resent 25 minutes after the first mail, the link still holds at +20."""
    browser, user, _ = await _pending(registration_client, account_db, publish)
    await rewind(account_db, user.id, timedelta(minutes=25))

    before = datetime.now(UTC)
    response = await resend(browser)
    after = datetime.now(UTC)

    assert response.status_code == 201
    row = await pending_of(account_db, user.id)
    assert row is not None
    assert before + timedelta(minutes=30) <= row.expires_at <= after + timedelta(minutes=30)
    assert before <= row.last_sent_at <= after
    assert row.expires_at > after + timedelta(minutes=20)


async def test_without_a_pending_change_a_resend_is_404(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    browser, _ = await signed_in(registration_client, account_db, email=EMAIL)

    response = await resend(browser)

    body = assert_error(response, 404, "ACCOUNT_EMAIL_CHANGE_NOT_FOUND")
    assert body["message"] == "There is no pending email change."
    assert email_change_mails(publish) == []
    assert _hits(registration_app) == 0


async def test_an_expired_pending_change_cannot_be_resent(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    browser, user = await signed_in(registration_client, account_db, email=EMAIL)
    await add_pending(account_db, user.id, NEW, sent_at=datetime.now(UTC) - timedelta(minutes=31))

    response = await resend(browser)

    assert_error(response, 404, "ACCOUNT_EMAIL_CHANGE_NOT_FOUND")
    assert email_change_mails(publish) == []
    assert _hits(registration_app) == 0


async def test_another_accounts_pending_change_is_not_resent(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """Only the caller's own change is reachable: another account's is 404 to them."""
    other = await add_user(account_db, email="other@example.com")
    await add_pending(account_db, other.id, NEW, sent_at=datetime.now(UTC) - COOLED)
    browser, _ = await signed_in(registration_client, account_db, email=EMAIL)

    response = await resend(browser)

    assert_error(response, 404, "ACCOUNT_EMAIL_CHANGE_NOT_FOUND")
    assert email_change_mails(publish) == []


async def test_01_04_s121_the_sixth_change_in_an_hour_keeps_the_previous_link(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S121] Five changes in the hour, then a cooled resend: 429, the old link stays."""
    browser, user, _ = await _pending(registration_client, account_db, publish)
    for _ in range(4):
        await rewind(account_db, user.id, COOLED)
        assert (await resend(browser)).status_code == 201
    await rewind(account_db, user.id, COOLED)
    before = await pending_of(account_db, user.id)
    assert before is not None
    held = _held(before)
    last = mailed_token(publish)

    response = await resend(browser)

    assert_error(response, 429, "ACCOUNT_EMAIL_CHANGE_LIMITED")
    assert "retry-after" not in response.headers
    after = await pending_of(account_db, user.id)
    assert after is not None
    assert _held(after) == held
    assert after.token_hash == hash_token(last)
    assert len(email_change_mails(publish)) == 5


async def test_a_resend_body_with_a_field_is_422(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    browser, user, _ = await _pending(registration_client, account_db, publish)
    await rewind(account_db, user.id, COOLED)

    response = await browser.request(
        "POST", RESENDS_PATH, json={"newEmail": "x@example.com"}, csrf=True
    )

    envelope = assert_error(response, 422, "VALIDATION_FAILED")
    assert [e["code"] for e in envelope["errors"]] == ["extra_forbidden"]
    assert len(email_change_mails(publish)) == 1


# --- 換 Email 只限已登入的本人：三種拒絕都沒寄信 ---------------------------------------------


async def test_signed_out_resend_is_401_unmailed(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    response = await registration_client.post(RESENDS_PATH, json={})

    assert_error(response, 401, "AUTH_REQUIRED")
    assert email_change_mails(publish) == []


async def test_a_resend_without_the_csrf_header_is_403_unmailed(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    browser, user, token = await _pending(registration_client, account_db, publish)
    await rewind(account_db, user.id, COOLED)

    response = await resend(browser, csrf=False)

    assert_error(response, 403, "CSRF_FAILED")
    assert len(email_change_mails(publish)) == 1
    assert _hits(registration_app) == 1
    row = await pending_of(account_db, user.id)
    assert row is not None
    assert row.token_hash == hash_token(token)


async def test_a_resend_with_the_edit_cell_off_is_403_unmailed(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    publish: PublishSpy,
) -> None:
    browser, user, token = await _pending(registration_client, account_db, publish)
    await rewind(account_db, user.id, COOLED)
    await turn_off(matrix_db, "user", "account.profile.edit")

    response = await resend(browser)

    assert_error(response, 403, "PERMISSION_DENIED")
    assert len(email_change_mails(publish)) == 1
    assert _hits(registration_app) == 1
    row = await pending_of(account_db, user.id)
    assert row is not None
    assert row.token_hash == hash_token(token)
