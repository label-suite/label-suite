"""``PasswordChangeService`` on the test database: all of it or none of it (01-05-S21, D12).

The service is built directly with real repositories; a failing step is a subclass handed
to the constructor, never a replaced object of the app. A second connection writes
between the read and the conditional ``UPDATE`` through a ``UserRepository`` subclass, the
injection point of design P-D4. Everything is read back on a separate session after the
service's session is committed again, so nothing may merely be left pending.
"""

import uuid
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from pydantic import SecretStr
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.passwords import PasswordHasher
from app.core.tokens import AccessTokenCodec, TokenKeys, hash_token
from app.modules.account.models import User
from app.modules.account.repository import PasswordTokenRepository, UserRepository
from app.modules.account.service import (
    AccountUpdateConflictError,
    CurrentPasswordInvalidError,
    GoogleSignInSessions,
    PasswordChangeService,
    ReauthLimitedError,
    ReauthLimitService,
    SessionService,
    SourceInfo,
)
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import PLAIN, add_password_link, add_user, sessions_of
from tests.support.clock import fake_utc_now
from tests.support.locked import locked
from tests.support.lockout import FakeLoginFailureStore
from tests.support.sessions import FailingRevocation

pytestmark = pytest.mark.integration

T0 = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
SOURCE = SourceInfo(address="203.0.113.7", user_agent="pytest")
NEW = "NewPass456"


class RevocationFailedError(RuntimeError):
    """Raised by the ``revoke_others`` of ``_failing_sessions``."""


def _failing_sessions(db: AsyncSession, **kwargs: Any) -> FailingRevocation:
    """A real ``SessionService`` whose ``revoke_others`` fails after the other writes."""
    failing = FailingRevocation(
        SessionService(db, **kwargs), RevocationFailedError(), ("revoke_others",)
    )
    return failing


class CountingHasher(PasswordHasher):
    """The real hasher, counting how often ``hash`` is called."""

    def __init__(self) -> None:
        self.hashed = 0

    async def hash(self, raw: str) -> str:
        """Count the call, then hash for real."""
        self.hashed += 1
        return await super().hash(raw)


class InterleavingUsers(UserRepository):
    """Reads the account, then lets another connection write ``values`` to it and commit."""

    def __init__(self, session: AsyncSession, engine: AsyncEngine, values: dict[str, Any]):
        super().__init__(session)
        self._engine = engine
        self._values = values

    async def get_by_id(self, user_id: uuid.UUID, *, fresh: bool = False) -> User | None:
        """Return the account as read, after another request changed it underneath."""
        user = await super().get_by_id(user_id, fresh=fresh)
        async with self._engine.begin() as conn:
            await conn.execute(update(User).where(User.id == user_id).values(**self._values))
        return user


@dataclass(frozen=True)
class Snapshot:
    """What a password change may write, as committed."""

    hashed_password: str | None
    credential_version: int
    link_invalidated_at: datetime | None
    revoked: tuple[bool, ...]


@pytest.fixture
async def reader(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """A second session on the same database, for reading back what was committed."""
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session


def _sessions(
    db: AsyncSession, cls: Callable[..., GoogleSignInSessions] = SessionService
) -> GoogleSignInSessions:
    return cls(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


def _reauth(store: FakeLoginFailureStore | None = None) -> ReauthLimitService:
    return ReauthLimitService(
        store or FakeLoginFailureStore(fake_utc_now), KEYS.reauth_limit, PasswordHasher()
    )


async def _snapshot(db: AsyncSession, user_id: uuid.UUID, raw: str) -> Snapshot:
    db.expire_all()
    user = await UserRepository(db).get_by_id(user_id)
    link = await PasswordTokenRepository(db).get_with_user(hash_token(raw))
    assert user is not None and link is not None
    sessions = await sessions_of(db, user_id)
    snapshot = Snapshot(
        hashed_password=user.hashed_password,
        credential_version=user.credential_version,
        link_invalidated_at=link[0].invalidated_at,
        revoked=tuple(s.revoked_at is not None for s in sessions),
    )
    await db.rollback()
    return snapshot


@dataclass(frozen=True)
class Setup:
    """The account, its stored hash, the kept session and an unused reset link."""

    user_id: uuid.UUID
    hashed_password: str
    principal: Principal
    link: str


async def _two_devices(db: AsyncSession) -> Setup:
    """Sign the account in on two devices; read every value before any rollback expires it."""
    user = await add_user(db)
    sessions = _sessions(db)
    this = await sessions.start(await locked(db, user), SOURCE, T0)
    await sessions.start(await locked(db, user), SOURCE, T0 + timedelta(seconds=1))
    await db.commit()
    raw = await add_password_link(db, user, created_at=T0)
    principal = Principal(user_id=user.id, session_id=this.session_id, role="user")
    assert user.hashed_password is not None
    return Setup(user.id, user.hashed_password, principal, raw)


async def test_01_05_s21_a_failure_while_ending_sessions_rolls_everything_back(
    account_db: AsyncSession, reader: AsyncSession
) -> None:
    """[01-05-S21] A failing step leaves the password, the link and both sessions unchanged."""
    setup = await _two_devices(account_db)
    before = await _snapshot(reader, setup.user_id, setup.link)
    service = PasswordChangeService(
        account_db, sessions=_sessions(account_db, _failing_sessions), reauth=_reauth()
    )

    with pytest.raises(RevocationFailedError):
        await service.change(setup.principal, PLAIN, NEW, T0 + timedelta(minutes=5))
    await account_db.commit()

    after = await _snapshot(reader, setup.user_id, setup.link)
    assert after == before
    assert (before.link_invalidated_at, before.revoked) == (None, (False, False))


async def test_a_limited_session_raises_before_hashing_the_new_password(
    account_db: AsyncSession,
) -> None:
    setup = await _two_devices(account_db)
    store = FakeLoginFailureStore(fake_utc_now)
    blocked = _reauth(store)
    for _ in range(10):
        with pytest.raises(CurrentPasswordInvalidError):
            await blocked.verify_current_password(setup.principal, setup.hashed_password, "x")
    hasher = CountingHasher()
    service = PasswordChangeService(
        account_db, sessions=_sessions(account_db), reauth=blocked, hasher=hasher
    )

    with pytest.raises(ReauthLimitedError):
        await service.change(setup.principal, PLAIN, NEW, T0)

    assert hasher.hashed == 0


@pytest.mark.parametrize(
    "values",
    [
        {"credential_version": User.credential_version + 1},
        {"hashed_password": "$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQ$changed"},
    ],
    ids=["credential-version", "password-hash"],
)
async def test_01_04_s104_a_concurrent_change_wins_and_this_one_writes_nothing(
    account_db: AsyncSession,
    reader: AsyncSession,
    migrated_engine: AsyncEngine,
    values: dict[str, Any],
) -> None:
    """[01-04-S104] A write between the read and the update makes this change a 409."""
    setup = await _two_devices(account_db)
    service = PasswordChangeService(
        account_db,
        sessions=_sessions(account_db),
        reauth=_reauth(),
        users=InterleavingUsers(account_db, migrated_engine, values),
    )

    with pytest.raises(AccountUpdateConflictError):
        await service.change(setup.principal, PLAIN, NEW, T0 + timedelta(minutes=5))
    await account_db.commit()

    after = await _snapshot(reader, setup.user_id, setup.link)
    assert (after.link_invalidated_at, after.revoked) == (None, (False, False))
    assert after.hashed_password is not None
    assert not await PasswordHasher().verify(after.hashed_password, NEW)
    expected_version = 1 if "credential_version" in values else 0
    assert after.credential_version == expected_version


async def test_a_first_password_loses_to_a_concurrent_first_password(
    account_db: AsyncSession, reader: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    setup = await _two_devices(account_db)
    async with migrated_engine.begin() as conn:
        await conn.execute(
            update(User).where(User.id == setup.user_id).values(hashed_password=None)
        )
    account_db.expire_all()
    other = await PasswordHasher().hash("Other789Pass")
    service = PasswordChangeService(
        account_db,
        sessions=_sessions(account_db),
        reauth=_reauth(),
        users=InterleavingUsers(account_db, migrated_engine, {"hashed_password": other}),
    )

    with pytest.raises(AccountUpdateConflictError):
        await service.change(setup.principal, None, NEW, T0)
    await account_db.commit()

    after = await _snapshot(reader, setup.user_id, setup.link)
    assert after.hashed_password == other
    assert (after.link_invalidated_at, after.revoked) == (None, (False, False))
