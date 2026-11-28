"""Helpers for the password-reset integration tests (reset-password task 2.4).

The app is the production assembly; queued mail is caught by ``PublishSpy`` at
``kombu.Producer.publish`` (third-party code only, testing-agent-rules T6). Rows are read
back through the ORM with ``populate_existing`` so a test sees what was committed.
"""

import re

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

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
