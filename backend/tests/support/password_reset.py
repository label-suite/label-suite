"""Helpers for the password-reset integration tests (reset-password tasks 2.4, 3.1).

The app is the production assembly; queued mail is caught by ``PublishSpy`` at
``kombu.Producer.publish`` (third-party code only, testing-agent-rules T6). Rows are read
back through the ORM with ``populate_existing`` so a test sees what was committed.
"""

import re

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tokens import hash_token
from app.mail import MailMessage
from app.modules.account.models import AccountPasswordResetRequest, AccountPasswordToken

RESET_REQUESTS_PATH = "/api/v1/password-reset-requests"


async def reset_links(db: AsyncSession) -> list[AccountPasswordToken]:
    """Return every password link, freshly read, oldest first."""
    result = await db.execute(
        select(AccountPasswordToken)
        .order_by(AccountPasswordToken.created_at)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def reset_requests(db: AsyncSession) -> list[AccountPasswordResetRequest]:
    """Return every reset request row, freshly read, oldest first."""
    result = await db.execute(
        select(AccountPasswordResetRequest)
        .order_by(AccountPasswordResetRequest.created_at)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


def mailed_link_value(mail: MailMessage) -> str:
    """Return the raw link value in the reset link of ``mail``."""
    found = re.search(r"/account/reset-password#token=([A-Za-z0-9_-]+)", mail.text)
    assert found is not None, "the mail holds no reset link"
    return found.group(1)


LINK_CHECKS_PATH = "/api/v1/password-link-checks"
LINK_REDEMPTIONS_PATH = "/api/v1/password-link-redemptions"
CANDIDATE = "NewSecret123"
"""A new password that meets the composition rule (spec ``password-reset``)."""
OTHER_CANDIDATE = "Another-Pass9"
"""A second compliant new password, for the second tab or the second attempt."""


async def check_link(http: httpx.AsyncClient, raw: str) -> httpx.Response:
    """``POST /api/v1/password-link-checks`` with ``raw``."""
    return await http.post(LINK_CHECKS_PATH, json={"token": raw})


async def redeem_link(
    http: httpx.AsyncClient, raw: str, new_value: str = CANDIDATE
) -> httpx.Response:
    """``POST /api/v1/password-link-redemptions`` with ``raw`` and ``new_value``."""
    return await http.post(LINK_REDEMPTIONS_PATH, json={"token": raw, "password": new_value})


async def link_by_value(db: AsyncSession, raw: str) -> AccountPasswordToken:
    """Return the password link whose raw value is ``raw``, freshly read."""
    result = await db.execute(
        select(AccountPasswordToken)
        .where(AccountPasswordToken.token_hash == hash_token(raw))
        .execution_options(populate_existing=True)
    )
    return result.scalar_one()
