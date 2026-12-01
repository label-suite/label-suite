"""Helpers for the Email-change integration tests (email-change tasks 3.2 onward).

The app under test is the production assembly; queued mail is caught by ``PublishSpy``
at ``kombu.Producer.publish`` and the counts live in the ``FakeLoginFailureStore`` the
shared fixtures put in ``app.state``. Moving a pending change back in time is test
set-up written straight to the table, the way the clock would have moved it, so no test
sleeps.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tokens import hash_token, new_opaque_token
from app.mail import MailMessage
from app.modules.account.models import AccountEmailChangeRequest
from tests.factories.accounts import PLAIN
from tests.support.browser import Browser
from tests.support.mail import PublishSpy
from tests.support.registration import link_token, queued_mails

__all__ = [
    "CHANGES_PATH",
    "PROFILE_LOCATION",
    "RESENDS_PATH",
    "VERIFICATIONS_PATH",
    "add_pending",
    "change_rows",
    "email_change_mails",
    "mailed_token",
    "pending_of",
    "resend",
    "rewind",
    "submit",
    "verify",
]

CHANGES_PATH = "/api/v1/email-changes"
RESENDS_PATH = "/api/v1/email-change-resends"
VERIFICATIONS_PATH = "/api/v1/email-change-verifications"
PROFILE_LOCATION = "/api/v1/current-profile"


async def submit(
    browser: Browser,
    new_email: str,
    current_password: str | None = PLAIN,
    *,
    csrf: bool = True,
    **extra: Any,
) -> httpx.Response:
    """Post a new Email; ``current_password=None`` leaves the field out."""
    body: dict[str, Any] = {"newEmail": new_email, **extra}
    if current_password is not None:
        body["currentPassword"] = current_password
    return await browser.request("POST", CHANGES_PATH, json=body, csrf=csrf)


async def resend(browser: Browser, *, csrf: bool = True) -> httpx.Response:
    """Post a resend with the empty body."""
    return await browser.request("POST", RESENDS_PATH, json={}, csrf=csrf)


async def verify(device: Browser | httpx.AsyncClient, token: str) -> httpx.Response:
    """Post a link token the way the landing page does: no CSRF header, cookies as held."""
    body = {"token": token}
    if isinstance(device, Browser):
        return await device.request("POST", VERIFICATIONS_PATH, json=body)
    return await device.post(VERIFICATIONS_PATH, json=body)


def email_change_mails(publish: PublishSpy) -> list[MailMessage]:
    """Return every Email-change mail handed to the queue, in order."""
    return [mail for mail in queued_mails(publish) if mail.kind == "email_change"]


def mailed_token(publish: PublishSpy) -> str:
    """Return the raw token of the last Email-change mail."""
    return link_token(email_change_mails(publish)[-1])


async def change_rows(db: AsyncSession) -> list[AccountEmailChangeRequest]:
    """Return every pending change, freshly read."""
    result = await db.execute(
        select(AccountEmailChangeRequest)
        .order_by(AccountEmailChangeRequest.pending_email)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def pending_of(db: AsyncSession, user_id: uuid.UUID) -> AccountEmailChangeRequest | None:
    """Return the account's pending change, freshly read, or ``None``."""
    result = await db.execute(
        select(AccountEmailChangeRequest)
        .where(AccountEmailChangeRequest.user_id == user_id)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def add_pending(
    db: AsyncSession,
    user_id: uuid.UUID,
    pending_email: str,
    *,
    sent_at: datetime | None = None,
    lifetime: timedelta = timedelta(minutes=30),
) -> str:
    """Insert and commit a pending change mailed at ``sent_at``; return its raw token."""
    sent = sent_at or datetime.now(UTC)
    raw = new_opaque_token()
    db.add(
        AccountEmailChangeRequest(
            user_id=user_id,
            pending_email=pending_email,
            token_hash=hash_token(raw),
            expires_at=sent + lifetime,
            last_sent_at=sent,
        )
    )
    await db.commit()
    return raw


async def rewind(db: AsyncSession, user_id: uuid.UUID, by: timedelta) -> None:
    """Move the account's pending change ``by`` into the past: its mail and its expiry."""
    row = await pending_of(db, user_id)
    assert row is not None, "no pending change to move"
    sent, expires = row.last_sent_at - by, row.expires_at - by
    await db.execute(
        update(AccountEmailChangeRequest)
        .where(AccountEmailChangeRequest.user_id == user_id)
        .values(last_sent_at=sent, expires_at=expires)
    )
    await db.commit()
