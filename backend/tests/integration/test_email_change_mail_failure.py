"""The mail service vanishing between the check and the queue (spec ``account-email-change``).

[01-04-S111] the backend half: the route's check found a mail service, but by the time
the mail is queued ``MailService.enqueue`` reports ``NOT_CONFIGURED``. No HTTP request can
remove the settings in between, so ``EmailChangeService`` is built directly on the test
database with its real repositories, a real composer and a ``MailService`` stand-in class
passed through the constructor (testing-agent-rules T6). The answer is ``409
ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`` and the pending change is back as it was.
"""

import secrets
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.celery_app import create_celery_app
from app.core.passwords import PasswordHasher
from app.core.tokens import TokenKeys, hash_token
from app.mail import DispatchStatus, MailDispatch, MailMessage, MailService
from app.modules.account.service import (
    EmailChangeLimitService,
    EmailChangeMailComposer,
    EmailChangePolicy,
    EmailChangeService,
    EmailChangeUnavailableError,
    ReauthLimitService,
)
from tests.factories.accounts import PLAIN, add_user
from tests.support.clock import fake_utc_now
from tests.support.email_change import add_pending, change_rows, pending_of
from tests.support.lockout import FakeLoginFailureStore
from tests.support.registration import PUBLIC_BASE_URL, mail_settings

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(secrets.token_urlsafe(48)))
NEW = "new@example.com"


class NotConfiguredMail(MailService):
    """A ``MailService`` whose deployment lost its mail settings: every enqueue says so."""

    def __init__(self, tmp_path: Path) -> None:
        settings = mail_settings(tmp_path)
        super().__init__(settings, create_celery_app(settings))
        self.enqueued: list[MailMessage] = []

    async def enqueue(self, message: MailMessage) -> MailDispatch:
        """Record the mail and report that no mail service is configured."""
        self.enqueued.append(message)
        return MailDispatch(DispatchStatus.NOT_CONFIGURED, None)


def _service(db: AsyncSession, mail: MailService) -> EmailChangeService:
    store = FakeLoginFailureStore(fake_utc_now)
    return EmailChangeService(
        db,
        policy=EmailChangePolicy(),
        reauth=ReauthLimitService(store, KEYS.reauth_limit, PasswordHasher()),
        limit=EmailChangeLimitService(store, KEYS.email_change_limit),
        composer=EmailChangeMailComposer(PUBLIC_BASE_URL),
        mail=mail,
    )


def _principal(user_id: uuid.UUID) -> Principal:
    return Principal(user_id=user_id, session_id=uuid.uuid4(), role="user")


async def test_01_04_s111_without_a_previous_change_nothing_is_left(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    """[01-04-S111] The enqueue reports no mail service: 409 and no pending change."""
    user = await add_user(account_db, email="amy@example.com")
    mail = NotConfiguredMail(tmp_path)

    with pytest.raises(EmailChangeUnavailableError):
        await _service(account_db, mail).submit(_principal(user.id), NEW, PLAIN, datetime.now(UTC))

    assert [m.to for m in mail.enqueued] == [NEW]
    assert await change_rows(account_db) == []


async def test_01_04_s111_a_previous_change_is_put_back_as_it_was(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    """[01-04-S111] The earlier pending change and its link are back unchanged."""
    user = await add_user(account_db, email="amy@example.com")
    sent = datetime.now(UTC) - timedelta(minutes=5)
    token = await add_pending(account_db, user.id, "first@example.com", sent_at=sent)
    before = await pending_of(account_db, user.id)
    assert before is not None
    held = (before.pending_email, before.token_hash, before.expires_at, before.last_sent_at)

    with pytest.raises(EmailChangeUnavailableError):
        await _service(account_db, NotConfiguredMail(tmp_path)).submit(
            _principal(user.id), NEW, PLAIN, datetime.now(UTC)
        )

    after = await pending_of(account_db, user.id)
    assert after is not None
    assert (after.pending_email, after.token_hash, after.expires_at, after.last_sent_at) == held
    assert after.token_hash == hash_token(token)


async def test_01_04_s111_a_resend_puts_the_previous_link_back(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    """[01-04-S111] The same on a resend: 409, the previous link and times are back."""
    user = await add_user(account_db, email="amy@example.com")
    sent = datetime.now(UTC) - timedelta(minutes=5)
    token = await add_pending(account_db, user.id, NEW, sent_at=sent)
    before = await pending_of(account_db, user.id)
    assert before is not None
    held = (before.pending_email, before.token_hash, before.expires_at, before.last_sent_at)

    with pytest.raises(EmailChangeUnavailableError):
        await _service(account_db, NotConfiguredMail(tmp_path)).resend(
            _principal(user.id), datetime.now(UTC)
        )

    after = await pending_of(account_db, user.id)
    assert after is not None
    assert (after.pending_email, after.token_hash, after.expires_at, after.last_sent_at) == held
    assert after.token_hash == hash_token(token)
