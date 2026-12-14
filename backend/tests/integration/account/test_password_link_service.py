"""``PasswordLinkService`` on the test database with an injected ``now`` (task 3.1, design D4).

The service is built directly with its real repositories and real hasher; only ``now`` is
chosen by the test, so nothing sleeps. Spec ``password-reset`` "用連結設定密碼的端點" →
"改動中途失敗全部回到原狀": the ``SessionService`` handed to the constructor raises from
``revoke_all``; the password hash, ``credential_version``, the link's ``used_at`` and
``invalidated_at`` and the account's session are then read back through the real
repositories on a separate session and must equal what they were before, even after the
service's session is committed again (so nothing was merely left pending). A unit-test double
could not show that the transaction really rolled back (design D4), so this runs on both
tiers. Also "重設連結三十分鐘內有效且只能用一次" and "受邀者的設定密碼連結 24 小時內可用" at
their exact boundaries. Nothing under ``app`` is replaced.
"""

import uuid
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.tokens import AccessTokenCodec, TokenKeys, hash_token
from app.modules.account.repository import (
    AccountSessionRepository,
    PasswordTokenRepository,
    UserRepository,
)
from app.modules.account.schemas import PasswordLinkPurpose
from app.modules.account.service import (
    GoogleSignInSessions,
    LinkUnusableError,
    PasswordLinkService,
    SessionService,
    SourceInfo,
)
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import PLAIN, add_password_link, add_user
from tests.support.locked import locked
from tests.support.sessions import FailingRevocation

pytestmark = pytest.mark.integration

T0 = datetime(2026, 11, 29, 8, 0, tzinfo=UTC)
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
CANDIDATE = "NewSecret123"
SOURCE = SourceInfo(address="203.0.113.7", user_agent="pytest")


class RevocationFailedError(RuntimeError):
    """Raised by the ``revoke_all`` of ``_failing_sessions``."""


def _failing_sessions(db: AsyncSession, **kwargs: Any) -> FailingRevocation:
    """A real ``SessionService`` whose ``revoke_all`` fails after the other writes."""
    failing = FailingRevocation(SessionService(db, **kwargs), RevocationFailedError())
    return failing


def _sessions(
    db: AsyncSession, cls: Callable[..., GoogleSignInSessions] = SessionService
) -> GoogleSignInSessions:
    return cls(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


@dataclass(frozen=True)
class Snapshot:
    """What a redemption may change, as committed."""

    hashed_password: str | None
    credential_version: int
    used_at: datetime | None
    invalidated_at: datetime | None
    session_revoked_at: datetime | None


@pytest.fixture
async def reader(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """A second session on the same database, for reading back what was committed."""
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session


async def _snapshot(
    db: AsyncSession, user_id: uuid.UUID, raw: str, session_id: uuid.UUID
) -> Snapshot:
    db.expire_all()
    user = await UserRepository(db).get_by_id(user_id)
    link = await PasswordTokenRepository(db).get_with_user(hash_token(raw))
    session = await AccountSessionRepository(db).get_with_user(session_id)
    assert user is not None and link is not None and session is not None
    snapshot = Snapshot(
        hashed_password=user.hashed_password,
        credential_version=user.credential_version,
        used_at=link[0].used_at,
        invalidated_at=link[0].invalidated_at,
        session_revoked_at=session[0].revoked_at,
    )
    await db.rollback()
    return snapshot


async def test_a_failure_while_revoking_sessions_rolls_everything_back(
    account_db: AsyncSession, reader: AsyncSession
) -> None:
    user = await add_user(account_db)
    user_id = user.id
    issued = await _sessions(account_db).start(await locked(account_db, user), SOURCE, T0)
    await account_db.commit()
    raw = await add_password_link(account_db, user, created_at=T0)
    before = await _snapshot(reader, user_id, raw, issued.session_id)
    service = PasswordLinkService(account_db, sessions=_sessions(account_db, _failing_sessions))

    with pytest.raises(RevocationFailedError):
        await service.redeem(raw, CANDIDATE, T0 + timedelta(minutes=5))
    # Nothing may be left pending: committing the same session now must not persist a write.
    await account_db.commit()

    after = await _snapshot(reader, user_id, raw, issued.session_id)
    assert after == before
    assert (before.used_at, before.invalidated_at, before.session_revoked_at) == (None, None, None)
    retry = PasswordLinkService(account_db, sessions=_sessions(account_db))
    assert (await retry.check(raw, T0 + timedelta(minutes=6))).purpose == "reset"


@pytest.mark.parametrize(
    ("purpose", "lifetime"),
    [("reset", timedelta(minutes=30)), ("invite", timedelta(hours=24))],
)
async def test_a_link_is_usable_until_the_moment_it_expires(
    account_db: AsyncSession, purpose: PasswordLinkPurpose, lifetime: timedelta
) -> None:
    user = await add_user(account_db, plain=None if purpose == "invite" else PLAIN)
    raw = await add_password_link(account_db, user, purpose=purpose, created_at=T0)
    service = PasswordLinkService(account_db, sessions=_sessions(account_db))
    edge = T0 + lifetime

    assert (await service.check(raw, edge - timedelta(microseconds=1))).purpose == purpose
    with pytest.raises(LinkUnusableError):
        await service.check(raw, edge)
    with pytest.raises(LinkUnusableError):
        await service.redeem(raw, CANDIDATE, edge)
    assert (await service.redeem(raw, CANDIDATE, edge - timedelta(seconds=1))).purpose == purpose
