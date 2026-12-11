"""Two simultaneous submits colliding on the pending change's key (system-design §交易邊界).

On PostgreSQL two submits for one account can both delete the old row and both insert,
so the second insert hits the primary key. SQLite serialises writes and never collides,
and no HTTP test can line two requests up exactly, so ``EmailChangeService`` is built
directly on the test database with an ``EmailChangeRequestRepository`` subclass whose
``replace`` raises the same ``IntegrityError`` a collision does, passed through the
constructor (testing-agent-rules T6). One collision is redone; a second is ``409
ACCOUNT_UPDATE_CONFLICT`` with nothing written.
"""

import secrets
import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import SecretStr
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.celery_app import create_celery_app
from app.core.passwords import PasswordHasher
from app.core.tokens import TokenKeys
from app.mail import MailService
from app.modules.account.models import AccountEmailChangeRequest
from app.modules.account.repository import EmailChangeRequestRepository, LockedAccount
from app.modules.account.service import (
    AccountUpdateConflictError,
    EmailChangeLimitService,
    EmailChangeMailComposer,
    EmailChangePolicy,
    EmailChangeService,
    ReauthLimitService,
)
from tests.factories.accounts import PLAIN, add_user
from tests.support.clock import fake_utc_now
from tests.support.email_change import change_rows
from tests.support.lockout import FakeLoginFailureStore
from tests.support.mail import PublishSpy
from tests.support.registration import PUBLIC_BASE_URL, mail_settings, queued_mails

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(secrets.token_urlsafe(48)))
NEW = "new@example.com"


class CollidingRequests(EmailChangeRequestRepository):
    """Raises a primary-key ``IntegrityError`` on the first ``collisions`` replaces."""

    def __init__(self, session: AsyncSession, collisions: int) -> None:
        super().__init__(session)
        self.collisions = collisions
        self.replaced = 0

    async def replace(self, account: LockedAccount, row: AccountEmailChangeRequest) -> None:
        """Collide like a concurrent insert, then behave normally."""
        self.replaced += 1
        if self.replaced <= self.collisions:
            raise IntegrityError("INSERT", {}, Exception("duplicate key"))
        await super().replace(account, row)


def _service(
    db: AsyncSession, tmp_path: Path, requests: EmailChangeRequestRepository
) -> tuple[EmailChangeService, FakeLoginFailureStore]:
    settings = mail_settings(tmp_path)
    store = FakeLoginFailureStore(fake_utc_now)
    service = EmailChangeService(
        db,
        policy=EmailChangePolicy(),
        reauth=ReauthLimitService(store, KEYS.reauth_limit, PasswordHasher()),
        limit=EmailChangeLimitService(store, KEYS.email_change_limit),
        composer=EmailChangeMailComposer(PUBLIC_BASE_URL),
        mail=MailService(settings, create_celery_app(settings)),
        requests=requests,
    )
    return service, store


def _principal(user_id: uuid.UUID) -> Principal:
    return Principal(user_id=user_id, session_id=uuid.uuid4(), role="user")


async def test_one_collision_is_redone_and_counted_once(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    user = await add_user(account_db, email="amy@example.com")
    requests = CollidingRequests(account_db, collisions=1)
    service, store = _service(account_db, tmp_path, requests)

    data = await service.submit(_principal(user.id), NEW, PLAIN, datetime.now(UTC))

    assert (data.email, data.resend_available_in_seconds) == (NEW, 60)
    assert requests.replaced == 2
    assert [r.pending_email for r in await change_rows(account_db)] == [NEW]
    assert [m.to for m in queued_mails(publish)] == [NEW]
    assert len(store.hits) == 1


async def test_a_second_collision_is_a_conflict_with_nothing_written(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    user = await add_user(account_db, email="amy@example.com")
    requests = CollidingRequests(account_db, collisions=2)
    service, _ = _service(account_db, tmp_path, requests)

    with pytest.raises(AccountUpdateConflictError):
        await service.submit(_principal(user.id), NEW, PLAIN, datetime.now(UTC))

    assert requests.replaced == 2
    assert await change_rows(account_db) == []
    assert queued_mails(publish) == []
