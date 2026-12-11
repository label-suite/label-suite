"""Submitting re-checks the account's credentials in the same transaction as the write.

Changing or first setting the password, setting one with a one-time link, linking Google
from the profile and the automatic link of a Google sign-in each cancel the account's
pending Email change (email-change design 9, 15). When one of them commits after a
submit has checked the current password but before it writes the new pending change, the
submit finds the credentials changed in its write transaction and answers ``409
ACCOUNT_UPDATE_CONFLICT`` with nothing written, so no pending change outlives the
cancellation. A resend in the same position finds its row gone and answers ``404``.

No HTTP request can be placed between those two steps, so ``EmailChangeService`` is built
directly on the test database with a ``UserRepository`` subclass, passed through the
constructor (testing-agent-rules T6), whose read right before the write first runs the
real credential change on a second session and commits it. On PostgreSQL a second test
starts the credential change after the submit has locked the account: it waits for the
submit's commit and then cancels the new row.
"""

import asyncio
import secrets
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
from app.modules.account.models import AccountEmailChangeRequest, User
from app.modules.account.repository import (
    EmailChangeRequestRepository,
    LockedAccount,
    UserRepository,
)
from app.modules.account.service import (
    AccountUpdateConflictError,
    EmailChangeLimitService,
    EmailChangeMailComposer,
    EmailChangeNotFoundError,
    EmailChangePolicy,
    EmailChangeService,
    GoogleFlowBinding,
    GoogleLinkService,
    GoogleLoginService,
    GoogleOidcFlow,
    PasswordChangeService,
    PasswordLinkService,
    ReauthLimitService,
    SessionService,
    SourceInfo,
)
from tests.conftest import TEST_AUTH_SECRET, TEST_DATABASE_URL, make_test_settings
from tests.factories.accounts import PLAIN, add_password_link, add_user, reload_user
from tests.support.clock import fake_utc_now
from tests.support.email_change import add_pending, pending_of, rewind
from tests.support.google_oidc import CLIENT_ID, REDIRECT_URI, FakeGoogle
from tests.support.locked import locked
from tests.support.lockout import FakeLoginFailureStore
from tests.support.mail import PublishSpy
from tests.support.password_reset import CANDIDATE
from tests.support.profile import set_user
from tests.support.registration import PUBLIC_BASE_URL, mail_settings, queued_mails

pytestmark = pytest.mark.integration

requires_postgres = pytest.mark.skipif(
    TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"
)

EMAIL = "user@example.com"
OLD_PENDING = "old@example.com"
NEW = "new@example.com"
CHOSEN = "NewPass456"
GOOGLE_SUBJECT = "google-sub-existing"
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
SOURCE = SourceInfo(address="203.0.113.7", user_agent="pytest")

Interleaved = Callable[[], Awaitable[None]]
"""Work run on another session between the submit's checks and its write."""


class InterleavingUsers(UserRepository):
    """A real ``UserRepository`` that runs ``between`` once, before one chosen read.

    ``before`` names the read: ``get_by_email`` is the submit's last read before it
    writes, ``get_by_id`` the resend's read between loading its row and rotating it.
    """

    def __init__(self, session: AsyncSession, before: str, between: Interleaved) -> None:
        super().__init__(session)
        self._before = before
        self._between: Interleaved | None = between

    async def _maybe_interleave(self, read: str) -> None:
        if read == self._before and self._between is not None:
            between, self._between = self._between, None
            await between()

    async def get_by_email(self, normalized: str) -> User | None:
        """Run the interleaved work first when it is placed here, then read."""
        await self._maybe_interleave("get_by_email")
        return await super().get_by_email(normalized)

    async def get_by_id(self, user_id: uuid.UUID, *, fresh: bool = False) -> User | None:
        """Run the interleaved work first when it is placed here, then read."""
        await self._maybe_interleave("get_by_id")
        return await super().get_by_id(user_id, fresh=fresh)


@pytest.fixture
async def other(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """A second session on the same database: the concurrent request's own connection."""
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session


def _sessions(db: AsyncSession) -> SessionService:
    return SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


def _reauth() -> ReauthLimitService:
    return ReauthLimitService(
        FakeLoginFailureStore(fake_utc_now), KEYS.reauth_limit, PasswordHasher()
    )


def _google_flow(tmp_path: Path) -> GoogleOidcFlow:
    settings = make_test_settings(tmp_path).model_copy(
        update={
            "google_client_id": CLIENT_ID,
            "google_client_secret": SecretStr(secrets.token_urlsafe(24)),
            "google_redirect_uri": REDIRECT_URI,
        }
    )
    return GoogleOidcFlow(settings, KEYS.oidc_flow)


def _email_change(
    db: AsyncSession,
    tmp_path: Path,
    users: UserRepository,
    requests: EmailChangeRequestRepository | None = None,
) -> EmailChangeService:
    settings = mail_settings(tmp_path)
    store = FakeLoginFailureStore(fake_utc_now)
    return EmailChangeService(
        db,
        policy=EmailChangePolicy(),
        reauth=ReauthLimitService(store, KEYS.reauth_limit, PasswordHasher()),
        limit=EmailChangeLimitService(store, KEYS.email_change_limit),
        composer=EmailChangeMailComposer(PUBLIC_BASE_URL),
        mail=MailService(settings, create_celery_app(settings)),
        users=users,
        requests=requests,
    )


class StartingRequests(EmailChangeRequestRepository):
    """Starts ``concurrent`` as a task right before the replace, once the account is locked.

    It then gives the task time to reach the lock and records whether it had finished.
    """

    def __init__(self, session: AsyncSession, concurrent: Interleaved) -> None:
        super().__init__(session)
        self._concurrent = concurrent
        self.task: asyncio.Task[None] | None = None
        self.finished_before_write: bool | None = None

    async def replace(self, account: LockedAccount, row: AccountEmailChangeRequest) -> None:
        """Start the concurrent work, let it block on the lock, then replace."""
        self.task = asyncio.create_task(self._concurrent())
        done, _ = await asyncio.wait({self.task}, timeout=0.5)
        self.finished_before_write = bool(done)
        await super().replace(account, row)


class _Case:
    """One credential change: how to prepare the account and how to run the change."""

    def __init__(self, db: AsyncSession, other: AsyncSession, google: FakeGoogle, tmp: Path):
        self.db, self.other, self.google, self.tmp = db, other, google, tmp

    async def account(self, *, google_only: bool = False) -> tuple[User, Principal]:
        if google_only:
            user = await add_user(self.db, email=EMAIL, plain=None, google_subject=GOOGLE_SUBJECT)
        else:
            user = await add_user(self.db, email=EMAIL)
        session = await _sessions(self.db).start(
            await locked(self.db, user), SOURCE, datetime.now(UTC)
        )
        await self.db.commit()
        return user, Principal(user_id=user.id, session_id=session.session_id, role="user")

    async def change_password(self, principal: Principal) -> None:
        service = PasswordChangeService(
            self.other, sessions=_sessions(self.other), reauth=_reauth()
        )
        await service.change(principal, PLAIN, CHOSEN, datetime.now(UTC))

    async def set_first_password(self, principal: Principal) -> None:
        service = PasswordChangeService(
            self.other, sessions=_sessions(self.other), reauth=_reauth()
        )
        await service.change(principal, None, CHOSEN, datetime.now(UTC))

    async def redeem_link(self, raw: str) -> None:
        service = PasswordLinkService(self.other, sessions=_sessions(self.other))
        await service.redeem(raw, CANDIDATE, datetime.now(UTC))

    async def link_google(self, principal: Principal) -> None:
        flow = _google_flow(self.tmp)
        started = await flow.begin(
            "link", GoogleFlowBinding(principal.user_id, principal.session_id)
        )
        state = self.google.remember(started.url)["state"]
        service = GoogleLinkService(
            self.other, flow=flow, sessions=_sessions(self.other), reauth=_reauth()
        )
        await service.complete(principal, "4/c", state, started.flow_cookie, datetime.now(UTC))

    async def google_sign_in(self) -> None:
        flow = _google_flow(self.tmp)
        started = await flow.begin("login")
        state = self.google.remember(started.url)["state"]
        service = GoogleLoginService(self.other, _sessions(self.other), flow)
        await service.complete("4/c", state, started.flow_cookie, SOURCE, datetime.now(UTC))


async def _prepare(case: _Case, path: str) -> tuple[User, Principal, str | None, Interleaved]:
    """Create the account for ``path`` and return the submit's password and the change."""
    if path == "password change":
        user, principal = await case.account()
        return user, principal, PLAIN, lambda: case.change_password(principal)
    if path == "first password":
        user, principal = await case.account(google_only=True)
        return user, principal, None, lambda: case.set_first_password(principal)
    if path == "password link":
        user, principal = await case.account()
        raw = await add_password_link(case.db, user)
        return user, principal, PLAIN, lambda: case.redeem_link(raw)
    if path == "google link":
        user, principal = await case.account()
        return user, principal, PLAIN, lambda: case.link_google(principal)
    user, principal = await case.account()
    return user, principal, PLAIN, case.google_sign_in


CREDENTIAL_CHANGES = [
    "password change",
    "first password",
    "password link",
    "google link",
    "google auto-link",
]


@pytest.mark.parametrize("path", CREDENTIAL_CHANGES)
async def test_a_credential_change_committed_mid_submit_leaves_no_pending_change(
    audit_db: AsyncSession,
    other: AsyncSession,
    google: FakeGoogle,
    tmp_path: Path,
    publish: PublishSpy,
    path: str,
) -> None:
    """The change cancels the old pending row; the submit then conflicts and writes nothing."""
    case = _Case(audit_db, other, google, tmp_path)
    user, principal, current, change = await _prepare(case, path)
    user_id = user.id
    await add_pending(audit_db, user_id, OLD_PENDING)
    service = _email_change(audit_db, tmp_path, InterleavingUsers(audit_db, "get_by_email", change))

    with pytest.raises(AccountUpdateConflictError):
        await service.submit(principal, NEW, current, datetime.now(UTC))

    assert await pending_of(other, user_id) is None
    assert (await reload_user(other, user_id)).email == EMAIL
    assert queued_mails(publish) == []


async def test_a_change_that_leaves_the_credentials_alone_does_not_stop_the_submit(
    account_db: AsyncSession, other: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    """Renaming the account in between is not a credential change: the submit goes ahead."""
    user = await add_user(account_db, email=EMAIL)
    user_id = user.id
    principal = Principal(user_id=user_id, session_id=uuid.uuid4(), role="user")

    async def rename() -> None:
        await set_user(other, user_id, name="陳大文")

    service = _email_change(
        account_db, tmp_path, InterleavingUsers(account_db, "get_by_email", rename)
    )

    data = await service.submit(principal, NEW, PLAIN, datetime.now(UTC))

    assert data.email == NEW
    row = await pending_of(other, user_id)
    assert row is not None
    assert row.pending_email == NEW
    assert [m.to for m in queued_mails(publish)] == [NEW]


async def test_a_resend_after_a_credential_change_cancelled_its_row_is_not_found(
    account_db: AsyncSession, other: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    """The conditional rotation finds no row: ``404``, no row comes back, no mail."""
    user = await add_user(account_db, email=EMAIL)
    user_id = user.id
    session = await _sessions(account_db).start(
        await locked(account_db, user), SOURCE, datetime.now(UTC)
    )
    await account_db.commit()
    principal = Principal(user_id=user_id, session_id=session.session_id, role="user")
    await add_pending(account_db, user_id, OLD_PENDING)
    await rewind(account_db, user_id, EmailChangePolicy().resend_cooldown)

    async def change_password() -> None:
        service = PasswordChangeService(other, sessions=_sessions(other), reauth=_reauth())
        await service.change(principal, PLAIN, CHOSEN, datetime.now(UTC))

    service = _email_change(
        account_db, tmp_path, InterleavingUsers(account_db, "get_by_id", change_password)
    )

    with pytest.raises(EmailChangeNotFoundError):
        await service.resend(principal, datetime.now(UTC))

    assert await pending_of(other, user_id) is None
    assert queued_mails(publish) == []


@pytest.mark.postgres
@requires_postgres
async def test_a_credential_change_started_after_the_lock_waits_and_cancels_the_new_row(
    account_db: AsyncSession, other: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    """The submit holds the account's row; the password change commits after it and cancels."""
    user = await add_user(account_db, email=EMAIL)
    user_id = user.id
    session = await _sessions(account_db).start(
        await locked(account_db, user), SOURCE, datetime.now(UTC)
    )
    await account_db.commit()
    principal = Principal(user_id=user_id, session_id=session.session_id, role="user")

    async def change_password() -> None:
        service = PasswordChangeService(other, sessions=_sessions(other), reauth=_reauth())
        await service.change(principal, PLAIN, CHOSEN, datetime.now(UTC))

    requests = StartingRequests(account_db, change_password)
    service = _email_change(account_db, tmp_path, UserRepository(account_db), requests)

    data = await service.submit(principal, NEW, PLAIN, datetime.now(UTC))
    assert requests.task is not None
    await requests.task

    assert data.email == NEW
    assert requests.finished_before_write is False
    assert await pending_of(other, user_id) is None
