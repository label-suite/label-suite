"""Changing the Email on a deployment without a mail service (spec ``account-email-change``).

The shared ``client`` serves the production app built from the harness settings, which
configure no mail service. Submitting and resending are both refused with ``409`` before
the body is read: nothing is written, mailed or counted. Authentication still comes first.
"""

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.service.reauth_limit import KEY_PREFIX as REAUTH_PREFIX
from tests.support.email_change import (
    CHANGES_PATH,
    RESENDS_PATH,
    add_pending,
    change_rows,
    pending_of,
    resend,
    submit,
)
from tests.support.mail import PublishSpy
from tests.support.profile import assert_error, signed_in

pytestmark = pytest.mark.integration

EMAIL = "amy@example.com"
NEW = "new@example.com"
UNAVAILABLE = "Changing your own email is not available."


def _hits(app: FastAPI) -> int:
    return len(app.state.email_change_limit_store.hits)


async def test_01_04_s27_a_submit_without_a_mail_service_is_409(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S27] No mail service: 409, no pending change, no mail, no count, no reauth."""
    assert not app.state.settings.mail_configured()
    browser, _ = await signed_in(client, account_db, email=EMAIL)

    response = await submit(browser, NEW, "Wrong-Horse-7")

    body = assert_error(response, 409, "ACCOUNT_EMAIL_CHANGE_UNAVAILABLE")
    assert body["message"] == UNAVAILABLE
    assert await change_rows(account_db) == []
    assert publish.calls == []
    assert _hits(app) == 0
    attempts = app.state.reauth_attempt_store.attempts
    assert not any(key.startswith(REAUTH_PREFIX) for key in attempts)


async def test_01_04_s27_the_409_comes_before_the_body_is_validated(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S27] A parseable body is 409 whatever it holds."""
    browser, _ = await signed_in(client, account_db, email=EMAIL)

    response = await browser.request(
        "POST", CHANGES_PATH, json={"newEmail": "not-an-email", "userId": "x"}, csrf=True
    )

    assert_error(response, 409, "ACCOUNT_EMAIL_CHANGE_UNAVAILABLE")


async def test_01_04_s82_a_resend_without_a_mail_service_is_409_and_the_link_stays(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S82] A pending change mailed earlier: the resend is 409, the row untouched."""
    browser, user = await signed_in(client, account_db, email=EMAIL)
    await add_pending(account_db, user.id, NEW, sent_at=datetime.now(UTC) - timedelta(minutes=2))
    before = await pending_of(account_db, user.id)
    assert before is not None
    held = (before.pending_email, before.token_hash, before.expires_at, before.last_sent_at)

    response = await resend(browser)

    assert_error(response, 409, "ACCOUNT_EMAIL_CHANGE_UNAVAILABLE")
    after = await pending_of(account_db, user.id)
    assert after is not None
    assert (after.pending_email, after.token_hash, after.expires_at, after.last_sent_at) == held
    assert publish.calls == []
    assert _hits(app) == 0


@pytest.mark.parametrize("path", [CHANGES_PATH, RESENDS_PATH])
async def test_signed_out_is_401_before_the_409(client: httpx.AsyncClient, path: str) -> None:
    response = await client.post(path, json={})

    assert_error(response, 401, "AUTH_REQUIRED")
