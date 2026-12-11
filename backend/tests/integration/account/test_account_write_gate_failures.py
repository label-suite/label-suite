"""A re-check that fails inside the lock answers each path's own error (issue #1017, both tiers).

The gate only reports which requirement failed; each service maps it to the error the
path answered before the gate existed. Signing in and changing the password are
interleaved with a credential change committed on another connection between the
password check and the write: the services are built directly with a ``PasswordHasher``
subclass passed to the constructor (testing-agent-rules T6), so sign-in raises
``InvalidCredentialsError`` with no session started and the change raises
``AccountUpdateConflictError``. Editing a deleted or missing account goes through the
real routes, and its envelope has ``data: null`` and only the path's stock message. The
daily reclaim still reclaims a deleted account's candidate, since it only needs the
account to exist.
"""

import json
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

import app as app_package
from app.core.auth import Principal
from app.core.passwords import PasswordHasher
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import AccountSession, User
from app.modules.account.service import AccountUpdateConflictError, InvalidCredentialsError
from app.modules.account.service.lockout import LoginLockoutService
from app.modules.account.service.login import PasswordLoginService
from app.modules.account.service.password_change import (
    PasswordChangeService,
)
from app.modules.account.service.reauth_limit import ReauthLimitService
from app.modules.account.service.session import SessionService, SourceInfo
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import PLAIN, add_user
from tests.support.avatar_sweeps import SweepHarness
from tests.support.locked import locked
from tests.support.lockout import FakeLoginFailureStore
from tests.support.profile import assert_error
from tests.support.users import admin, user_path

pytestmark = pytest.mark.integration

CATALOG = frozenset(
    json.loads((Path(app_package.__file__).parent / "i18n/en/messages.json").read_text()).values()
)
"""Every English message the API can answer with."""

FAILURES = ("missing", "deleted", "inactive", "credentials_changed", "email_changed")
REPLACEMENT = "Another-Horse-8"
NOW = datetime(2026, 12, 3, 18, 0, tzinfo=UTC)
Concurrent = Callable[[], Awaitable[None]]


class InterleavingHasher(PasswordHasher):
    """A real hasher that runs ``concurrent`` once, right after the password is checked.

    Login verifies and then writes; changing the password verifies, hashes the new one
    and then writes. Both checks are done by then, and the write has not started.
    """

    def __init__(self, concurrent: Concurrent, *, on: str) -> None:
        super().__init__()
        self._concurrent: Concurrent | None = concurrent
        self._on = on

    async def _interleave(self) -> None:
        if self._concurrent is not None:
            concurrent, self._concurrent = self._concurrent, None
            await concurrent()

    async def verify(self, hashed: str, raw: str) -> bool:
        """Verify, then let the concurrent change commit when pausing on ``verify``."""
        result = await super().verify(hashed, raw)
        if self._on == "verify":
            await self._interleave()
        return result

    async def hash(self, raw: str) -> str:
        """Hash, then let the concurrent change commit when pausing on ``hash``."""
        result = await super().hash(raw)
        if self._on == "hash":
            await self._interleave()
        return result


def _change_password_elsewhere(engine: AsyncEngine, user_id: uuid.UUID) -> Concurrent:
    async def change() -> None:
        async with async_sessionmaker(engine)() as other:
            new_hash = await PasswordHasher().hash("Changed-Elsewhere-9")
            await other.execute(
                update(User)
                .where(User.id == user_id)
                .values(
                    hashed_password=new_hash,
                    credential_version=User.credential_version + 1,
                )
            )
            await other.commit()

    return change


def _assert_opaque(response: httpx.Response, status: int, code: str, user_id: uuid.UUID) -> None:
    body = assert_error(response, status, code)
    assert body["data"] is None
    message = body["message"]
    assert str(user_id) not in message and user_id.hex not in message
    # The path's own stock message, nothing appended: a gate failure can only appear in it
    # as a word of that stock text ("Account deleted"), never as the gate's report.
    assert message in CATALOG
    assert not [failure for failure in FAILURES if "_" in failure and failure in message]


KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
SOURCE = SourceInfo(address="203.0.113.7", user_agent="pytest")


def _sessions(db: AsyncSession) -> SessionService:
    return SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


async def _session_count(db: AsyncSession) -> int:
    return int((await db.execute(select(func.count()).select_from(AccountSession))).scalar_one())


async def test_signing_in_while_the_password_changes_elsewhere_starts_no_session(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    user = await add_user(account_db)
    hasher = InterleavingHasher(_change_password_elsewhere(migrated_engine, user.id), on="verify")
    lockout = LoginLockoutService(FakeLoginFailureStore(), KEYS.lockout)

    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as db:
        service = PasswordLoginService(db, _sessions(db), lockout, hasher)
        with pytest.raises(InvalidCredentialsError):
            await service.login(user.email, PLAIN, SOURCE, datetime.now(UTC))

    assert await _session_count(account_db) == 0


async def test_changing_the_password_while_it_changes_elsewhere_is_a_conflict(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    user = await add_user(account_db)
    version = user.credential_version
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as db:
        issued = await _sessions(db).start(await locked(db, user.id), SOURCE, datetime.now(UTC))
        await db.commit()
    principal = Principal(user_id=user.id, session_id=issued.session_id, role="user")
    hasher = InterleavingHasher(_change_password_elsewhere(migrated_engine, user.id), on="hash")
    reauth = ReauthLimitService(FakeLoginFailureStore(), KEYS.reauth_limit, PasswordHasher())

    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as db:
        service = PasswordChangeService(db, sessions=_sessions(db), reauth=reauth, hasher=hasher)
        with pytest.raises(AccountUpdateConflictError):
            await service.change(principal, PLAIN, REPLACEMENT, datetime.now(UTC))

    stored = await account_db.execute(
        select(User.credential_version)
        .where(User.id == user.id)
        .execution_options(populate_existing=True)
    )
    assert stored.scalar_one() == version + 1


async def test_editing_a_deleted_account_answers_user_deleted(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    gone = await add_user(audit_db, email="gone@example.com", anonymized=True, is_active=False)
    body = {"name": "Ann", "email": "ann@example.com", "role": "user"}

    response = await browser.request("PUT", user_path(gone.id), json=body, csrf=True)

    _assert_opaque(response, 409, "ACCOUNT_USER_DELETED", gone.id)


async def test_editing_an_account_that_does_not_exist_answers_not_found(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    missing = uuid.uuid4()
    body = {"name": "Ann", "email": "ann@example.com", "role": "user"}

    response = await browser.request("PUT", user_path(missing), json=body, csrf=True)

    _assert_opaque(response, 404, "NOT_FOUND", missing)


async def test_the_daily_reclaim_still_reclaims_a_deleted_accounts_candidate(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    key = sweeps.save(user.id)
    sweeps.sweep(clock=lambda: NOW)
    await account_db.execute(
        update(User)
        .where(User.id == user.id)
        .values(anonymized_at=NOW, anonymized_code="ABC234", is_active=False)
    )
    await account_db.commit()

    reclaimed, _ = sweeps.daily(NOW + timedelta(days=1))

    assert reclaimed.deleted == 1
    assert not sweeps.exists(user.id, key)
