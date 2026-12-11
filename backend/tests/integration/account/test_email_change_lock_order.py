"""Submitting and using an Email-change link lock the same rows in the same order.

Both lock the account's ``users`` row before the pending change, so a submit and a link
use for the same account never wait on each other in a cycle. The first test records the
order of the verification's statements through repository subclasses passed to its
constructor (testing-agent-rules T6) and runs on both databases. The second, on
PostgreSQL only, runs a link use on a second connection while a submit holds the
account's row: the link use waits, the submit commits, and the link use then finds its
link replaced and answers ``400 ACCOUNT_LINK_UNUSABLE``, with no database error.
"""

import asyncio
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.celery_app import create_celery_app
from app.core.passwords import PasswordHasher
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.mail import MailService
from app.modules.account.models import AccountEmailChangeRequest
from app.modules.account.repository import (
    EmailChangeRequestRepository,
    LockedAccount,
    UserRepository,
)
from app.modules.account.repository.account_lock import AccountRowLock
from app.modules.account.service import (
    EmailChangeLimitService,
    EmailChangeMailComposer,
    EmailChangePolicy,
    EmailChangeService,
    EmailChangeVerificationService,
    LinkUnusableError,
    ReauthLimitService,
    SessionService,
)
from app.modules.account.service.account_gate import AccountWriteGate
from tests.conftest import TEST_AUTH_SECRET, TEST_DATABASE_URL
from tests.factories.accounts import PLAIN, add_user, reload_user
from tests.support.authz import matrix_authorizer
from tests.support.clock import fake_utc_now
from tests.support.email_change import add_pending, pending_of
from tests.support.lockout import FakeLoginFailureStore
from tests.support.mail import PublishSpy
from tests.support.registration import PUBLIC_BASE_URL, mail_settings, queued_mails

pytestmark = pytest.mark.integration

requires_postgres = pytest.mark.skipif(
    TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"
)

EMAIL = "user@example.com"
OLD_PENDING = "old@example.com"
NEW = "new@example.com"
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))


class RecordingLock(AccountRowLock):
    """A real ``AccountRowLock`` that appends the lock to ``calls``."""

    def __init__(self, session: AsyncSession, calls: list[str]) -> None:
        super().__init__(session)
        self._calls = calls

    async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
        """Record, then lock."""
        self._calls.append("lock users")
        return await super().acquire(user_id)


class RecordingUsers(UserRepository):
    """A real ``UserRepository`` that appends the Email write to ``calls``."""

    def __init__(self, session: AsyncSession, calls: list[str]) -> None:
        super().__init__(session)
        self._calls = calls

    async def change_email(self, account: LockedAccount, new_email: str) -> None:
        """Record, then change the Email."""
        self._calls.append("update users")
        await super().change_email(account, new_email)


class RecordingRequests(EmailChangeRequestRepository):
    """A real ``EmailChangeRequestRepository`` that records when the row is taken."""

    def __init__(self, session: AsyncSession, calls: list[str]) -> None:
        super().__init__(session)
        self._calls = calls

    async def take_if_usable(self, account: LockedAccount, token_hash: str, now: datetime) -> bool:
        """Record, then take."""
        self._calls.append("take request")
        return await super().take_if_usable(account, token_hash, now)


class StartingRequests(EmailChangeRequestRepository):
    """Starts ``concurrent`` right before the submit's replace, while the account is locked."""

    def __init__(self, session: AsyncSession, concurrent: Callable[[], Awaitable[None]]) -> None:
        super().__init__(session)
        self._concurrent = concurrent
        self.task: asyncio.Task[None] | None = None
        self.finished_before_write: bool | None = None

    async def replace(self, account: LockedAccount, row: AccountEmailChangeRequest) -> None:
        """Start the concurrent work, give it time to reach the lock, then replace."""
        self.task = asyncio.create_task(self._concurrent())
        done, _ = await asyncio.wait({self.task}, timeout=0.5)
        self.finished_before_write = bool(done)
        await super().replace(account, row)


@pytest.fixture
async def other(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """A second session on the same database: the concurrent request's own connection."""
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session


def _sessions(db: AsyncSession) -> SessionService:
    return SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


def _verification(
    db: AsyncSession,
    users: UserRepository | None = None,
    requests: EmailChangeRequestRepository | None = None,
    lock: AccountRowLock | None = None,
) -> EmailChangeVerificationService:
    return EmailChangeVerificationService(
        db,
        sessions=_sessions(db),
        authorizer=matrix_authorizer(),
        users=users,
        requests=requests,
        gate=AccountWriteGate(db, lock=lock),
    )


async def test_using_the_link_locks_the_account_before_taking_the_pending_change(
    account_db: AsyncSession,
) -> None:
    """The ``users`` row is locked first, the pending change taken next, the Email last."""
    user = await add_user(account_db, email=EMAIL)
    user_id = user.id
    token = await add_pending(account_db, user_id, NEW)
    calls: list[str] = []
    service = _verification(
        account_db,
        RecordingUsers(account_db, calls),
        RecordingRequests(account_db, calls),
        RecordingLock(account_db, calls),
    )

    await service.verify(token, None, datetime.now(UTC))

    assert calls == ["lock users", "take request", "update users"]
    assert (await reload_user(account_db, user_id)).email == NEW
    assert await pending_of(account_db, user_id) is None


async def test_a_link_for_a_vanished_account_is_unusable_and_kept(
    account_db: AsyncSession,
) -> None:
    """With no account to lock, the link is refused before its row is taken."""
    user = await add_user(account_db, email=EMAIL)
    user_id = user.id
    token = await add_pending(account_db, user_id, NEW)
    calls: list[str] = []

    class VanishedLock(RecordingLock):
        async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
            """Record, and find no account."""
            self._calls.append("lock users")
            return None

    service = _verification(
        account_db,
        RecordingUsers(account_db, calls),
        RecordingRequests(account_db, calls),
        VanishedLock(account_db, calls),
    )

    with pytest.raises(LinkUnusableError):
        await service.verify(token, None, datetime.now(UTC))

    assert calls == ["lock users"]
    assert await pending_of(account_db, user_id) is not None


@pytest.mark.postgres
@requires_postgres
async def test_a_link_used_while_a_submit_holds_the_account_waits_without_a_database_error(
    account_db: AsyncSession, other: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    """The link use waits for the submit, then finds its link replaced: ``400``, no deadlock."""
    user = await add_user(account_db, email=EMAIL)
    user_id = user.id
    old_token = await add_pending(account_db, user_id, OLD_PENDING)

    async def use_old_link() -> None:
        await _verification(other).verify(old_token, None, datetime.now(UTC))

    requests = StartingRequests(account_db, use_old_link)
    settings = mail_settings(tmp_path)
    store = FakeLoginFailureStore(fake_utc_now)
    submit = EmailChangeService(
        account_db,
        policy=EmailChangePolicy(),
        reauth=ReauthLimitService(store, KEYS.reauth_limit, PasswordHasher()),
        limit=EmailChangeLimitService(store, KEYS.email_change_limit),
        composer=EmailChangeMailComposer(PUBLIC_BASE_URL),
        mail=MailService(settings, create_celery_app(settings)),
        requests=requests,
    )
    principal = Principal(user_id=user_id, session_id=uuid.uuid4(), role="user")

    data = await submit.submit(principal, NEW, PLAIN, datetime.now(UTC))
    assert requests.task is not None
    with pytest.raises(LinkUnusableError):
        await requests.task

    assert data.email == NEW
    assert requests.finished_before_write is False
    assert (await reload_user(other, user_id)).email == EMAIL
    row = await pending_of(other, user_id)
    assert row is not None
    assert row.pending_email == NEW
    assert [m.to for m in queued_mails(publish)] == [NEW]
