"""Putting a pending change back after a failed queue locks the account first (issue #1017).

Spec ``account-email-change`` "寄不出驗證信時的還原也先鎖住帳號": the submit committed its
pending change, the queue refuses the mail, and the service puts the previous state
back in a second transaction. When the account was deleted in between (anonymised in
place, its pending change cancelled), the answer is still ``503
ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE``, the row stays anonymised and no pending change
reappears. The restore transaction locks ``users`` before it writes
``account_email_change_request``. The queue is a ``MailService`` stand-in passed through
the constructor (testing-agent-rules T6); the deletion runs on its own session inside
the refused enqueue. Both tiers.
"""

import secrets
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import SecretStr
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.celery_app import create_celery_app
from app.core.passwords import PasswordHasher
from app.core.tokens import TokenKeys
from app.mail import MailDispatch, MailMessage, MailQueueUnavailableError, MailService
from app.modules.account.models import AccountEmailChangeRequest, User
from app.modules.account.service import (
    EmailChangeLimitService,
    EmailChangeMailComposer,
    EmailChangePolicy,
    EmailChangeQueueUnavailableError,
    EmailChangeService,
    ReauthLimitService,
)
from tests.factories.accounts import PLAIN, add_user, reload_user
from tests.support.clock import fake_utc_now
from tests.support.email_change import change_rows
from tests.support.lockout import FakeLoginFailureStore
from tests.support.registration import PUBLIC_BASE_URL, mail_settings
from tests.support.write_order import Write, is_lock_of, recorded_writes

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(secrets.token_urlsafe(48)))
NEW = "new@example.com"
Concurrent = Callable[[], Awaitable[None]]


class RefusingMail(MailService):
    """A queue that refuses every mail, after running ``before_refusal`` once."""

    def __init__(self, tmp_path: Path, before_refusal: Concurrent | None) -> None:
        settings = mail_settings(tmp_path)
        super().__init__(settings, create_celery_app(settings))
        self._before_refusal = before_refusal
        self.refused_at: int | None = None
        self.writes: list[Write] | None = None

    async def enqueue(self, message: MailMessage) -> MailDispatch:
        """Run the concurrent change, note where the restore starts, then refuse."""
        if self._before_refusal is not None:
            await self._before_refusal()
        if self.writes is not None:
            self.refused_at = len(self.writes)
        raise MailQueueUnavailableError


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


def _deleted_elsewhere(db: AsyncSession, user_id: uuid.UUID) -> Concurrent:
    """Anonymise the account and cancel its pending change on another session."""

    async def delete_account() -> None:
        async with async_sessionmaker(db.bind)() as other:
            await other.execute(
                delete(AccountEmailChangeRequest).where(
                    AccountEmailChangeRequest.user_id == user_id
                )
            )
            await other.execute(
                update(User)
                .where(User.id == user_id)
                .values(
                    is_active=False,
                    anonymized_at=datetime.now(UTC),
                    anonymized_code="ABC234",
                    email=f"deleted-{user_id.hex}@deleted.invalid",
                )
            )
            await other.commit()

    return delete_account


async def test_a_restore_after_the_account_was_deleted_writes_nothing_back(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    user = await add_user(account_db, email="amy@example.com")
    mail = RefusingMail(tmp_path, _deleted_elsewhere(account_db, user.id))

    with recorded_writes() as writes:
        mail.writes = writes
        with pytest.raises(EmailChangeQueueUnavailableError):
            await _service(account_db, mail).submit(
                _principal(user.id), NEW, PLAIN, datetime.now(UTC)
            )

    stored = await reload_user(account_db, user.id)
    assert stored.anonymized_at is not None and stored.is_active is False
    assert stored.email == f"deleted-{user.id.hex}@deleted.invalid"
    assert await change_rows(account_db) == []
    assert mail.refused_at is not None
    restore = writes[mail.refused_at :]
    changes = [i for i, w in enumerate(restore) if w.table == "account_email_change_request"]
    locks = [i for i, w in enumerate(restore) if is_lock_of(w, user.id)]
    assert locks, [w.statement for w in restore]
    assert all(locks[0] < i for i in changes), [w.statement for w in restore]


async def test_a_restore_while_the_account_exists_puts_the_change_back(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    user = await add_user(account_db, email="amy@example.com")
    mail = RefusingMail(tmp_path, None)

    with pytest.raises(EmailChangeQueueUnavailableError):
        await _service(account_db, mail).submit(_principal(user.id), NEW, PLAIN, datetime.now(UTC))

    assert await change_rows(account_db) == []
    assert (await reload_user(account_db, user.id)).email == "amy@example.com"
