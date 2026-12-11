"""A resend re-checks the account inside its lock before rotating the link (issue #1017).

Spec ``account-email-change`` "重新寄送驗證信時帳號剛被停用／刪除": the resend has read the
pending change, and right before it locks the account another connection deactivates or
deletes the account and commits. The resend refuses with ``AuthenticationRequiredError``
(``401 AUTH_REQUIRED``): the link is not rotated, the hourly count is not taken and no
mail is queued. ``EmailChangeService`` is built directly on the test database with a
gate whose ``AccountRowLock`` subclass runs the change right before the lock, and a
``MailService`` stand-in, both through the constructor (testing-agent-rules T6). Both
tiers.
"""

import secrets
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from pydantic import SecretStr
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.auth import AuthenticationRequiredError, Principal
from app.core.celery_app import create_celery_app
from app.core.passwords import PasswordHasher
from app.core.tokens import TokenKeys
from app.mail import DispatchStatus, MailDispatch, MailMessage, MailService
from app.modules.account.models import AccountEmailChangeRequest, User
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AccountRowLock
from app.modules.account.service import (
    EmailChangeLimitService,
    EmailChangeMailComposer,
    EmailChangePolicy,
    EmailChangeService,
    ReauthLimitService,
)
from app.modules.account.service.account_gate import AccountWriteGate
from tests.factories.accounts import add_user
from tests.support.clock import fake_utc_now
from tests.support.email_change import add_pending, pending_of
from tests.support.lockout import FakeLoginFailureStore
from tests.support.registration import PUBLIC_BASE_URL, mail_settings

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(secrets.token_urlsafe(48)))
Concurrent = Callable[[], Awaitable[None]]


class PausingLock(AccountRowLock):
    """Runs ``before_lock`` once, right before the account is locked."""

    def __init__(self, session: AsyncSession, before_lock: Concurrent) -> None:
        super().__init__(session)
        self._before_lock: Concurrent | None = before_lock

    async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
        if self._before_lock is not None:
            pending, self._before_lock = self._before_lock, None
            await pending()
        return await super().acquire(user_id)


class RecordingMail(MailService):
    """A ``MailService`` that records every mail and reports it queued."""

    def __init__(self, tmp_path: Path) -> None:
        settings = mail_settings(tmp_path)
        super().__init__(settings, create_celery_app(settings))
        self.enqueued: list[MailMessage] = []

    async def enqueue(self, message: MailMessage) -> MailDispatch:
        """Record the mail and report it queued."""
        self.enqueued.append(message)
        return MailDispatch(DispatchStatus.QUEUED, "mail-1")


def _ended(engine: AsyncEngine, user_id: uuid.UUID, *, deleted: bool) -> Concurrent:
    """Deactivate the account, or delete it the way a deletion does, and commit."""

    async def change() -> None:
        values: dict[str, object] = {"is_active": False}
        async with async_sessionmaker(engine)() as other:
            if deleted:
                values |= {"anonymized_at": datetime.now(UTC), "anonymized_code": "ABC234"}
                await other.execute(
                    delete(AccountEmailChangeRequest).where(
                        AccountEmailChangeRequest.user_id == user_id
                    )
                )
            await other.execute(update(User).where(User.id == user_id).values(**values))
            await other.commit()

    return change


@pytest.mark.parametrize("deleted", [False, True], ids=["deactivated", "deleted"])
async def test_a_resend_for_an_account_just_ended_rotates_and_sends_nothing(
    account_db: AsyncSession, migrated_engine: AsyncEngine, tmp_path: Path, deleted: bool
) -> None:
    user = await add_user(account_db, email="amy@example.com")
    sent = datetime.now(UTC) - timedelta(minutes=2)
    await add_pending(account_db, user.id, "new@example.com", sent_at=sent)
    before = await pending_of(account_db, user.id)
    assert before is not None
    held_hash = before.token_hash
    store = FakeLoginFailureStore(fake_utc_now)
    mail = RecordingMail(tmp_path)
    principal = Principal(user_id=user.id, session_id=uuid.uuid4(), role="user")

    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as db:
        lock = PausingLock(db, _ended(migrated_engine, user.id, deleted=deleted))
        service = EmailChangeService(
            db,
            policy=EmailChangePolicy(),
            reauth=ReauthLimitService(store, KEYS.reauth_limit, PasswordHasher()),
            limit=EmailChangeLimitService(store, KEYS.email_change_limit),
            composer=EmailChangeMailComposer(PUBLIC_BASE_URL),
            mail=mail,
            gate=AccountWriteGate(db, lock=lock),
        )
        with pytest.raises(AuthenticationRequiredError):
            await service.resend(principal, datetime.now(UTC))

    after = await pending_of(account_db, user.id)
    if deleted:
        assert after is None
    else:
        assert after is not None and after.token_hash == held_hash
    assert store.hits == []
    assert mail.enqueued == []
