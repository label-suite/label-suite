"""Setting a password with a link locks the account before it uses the link (issue #1017).

Spec ``password-reset`` "用連結設定密碼與同一帳號的其他改動依先後生效": the redemption reads
the link without writing, enters the account write gate, and only then uses the link and
writes the password. ``PasswordLinkService`` is built directly with real repositories and
a gate whose ``AccountRowLock`` subclass runs another connection's change right before the
lock (testing-agent-rules T6). A deactivation committed there refuses the link; a Google
link committed there is kept, and the credential version ends at the original plus two.
On PostgreSQL a deactivation that already holds the account row makes the redemption wait
and then refuse it, without a deadlock.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import User
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AccountRowLock
from app.modules.account.service import (
    LinkUnusableError,
    PasswordLinkService,
    SessionService,
    UserAdminService,
)
from app.modules.account.service.account_gate import AccountWriteGate
from tests.conftest import TEST_AUTH_SECRET, TEST_DATABASE_URL
from tests.factories.accounts import add_password_link, add_user, reload_user
from tests.support.profile import signed_in
from tests.support.write_order import recorded_writes

pytestmark = pytest.mark.integration

requires_postgres = pytest.mark.skipif(
    TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"
)

KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
CANDIDATE = "NewSecret123"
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


def _sessions(db: AsyncSession) -> SessionService:
    return SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


def _service(db: AsyncSession, before_lock: Concurrent) -> PasswordLinkService:
    gate = AccountWriteGate(db, lock=PausingLock(db, before_lock))
    return PasswordLinkService(db, sessions=_sessions(db), gate=gate)


def _change_elsewhere(engine: AsyncEngine, user_id: uuid.UUID, **values: object) -> Concurrent:
    async def change() -> None:
        async with async_sessionmaker(engine)() as other:
            await other.execute(update(User).where(User.id == user_id).values(**values))
            await other.commit()

    return change


async def _noop() -> None:
    return None


async def test_the_account_is_locked_before_the_link_is_used(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    user = await add_user(account_db)
    raw = await add_password_link(account_db, user)

    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as db:
        with recorded_writes() as writes:
            await _service(db, _noop).redeem(raw, CANDIDATE, datetime.now(UTC))

    tables = [write.table for write in writes]
    assert tables[0] == "users", tables
    assert "account_password_token" in tables
    assert tables.index("users") < tables.index("account_password_token")


async def test_a_deactivation_before_the_lock_refuses_the_link(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    user = await add_user(account_db)
    raw = await add_password_link(account_db, user)
    version = user.credential_version
    deactivate = _change_elsewhere(migrated_engine, user.id, is_active=False)

    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as db:
        with pytest.raises(LinkUnusableError):
            await _service(db, deactivate).redeem(raw, CANDIDATE, datetime.now(UTC))

    stored = await reload_user(account_db, user.id)
    assert (stored.is_active, stored.credential_version) == (False, version)


async def test_a_google_link_before_the_lock_is_kept_and_the_version_rises_twice(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    browser, user = await signed_in(client, account_db)
    raw = await add_password_link(account_db, user)
    version = user.credential_version
    link_google = _change_elsewhere(
        migrated_engine,
        user.id,
        google_subject="google-sub-1",
        google_email="amy@gmail.com",
        credential_version=User.credential_version + 1,
    )

    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as db:
        await _service(db, link_google).redeem(raw, CANDIDATE, datetime.now(UTC))

    stored = await reload_user(account_db, user.id)
    assert stored.credential_version == version + 2
    assert (stored.google_subject, stored.google_email) == ("google-sub-1", "amy@gmail.com")
    assert (await browser.me()).status_code == 401


@pytest.mark.postgres
@requires_postgres
async def test_a_deactivation_holding_the_account_and_a_redemption_do_not_deadlock(
    audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    admin = await add_user(audit_db, email="admin@example.com", role="super_admin")
    user = await add_user(audit_db)
    raw = await add_password_link(audit_db, user)
    version = user.credential_version
    principal = Principal(user_id=admin.id, session_id=admin.id, role="super_admin")
    factory = async_sessionmaker(migrated_engine, expire_on_commit=False)
    holding = asyncio.Event()
    release = asyncio.Event()

    class HoldingLock(AccountRowLock):
        """The deactivation's lock: holds the account until the redemption is waiting."""

        async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
            account = await super().acquire(user_id)
            holding.set()
            await release.wait()
            return account

    async def deactivate() -> str:
        async with factory() as db:
            gate = AccountWriteGate(db, lock=HoldingLock(db))
            service = UserAdminService(db, sessions=_sessions(db), mail_configured=False, gate=gate)
            data = await service.set_status(principal, user.id, active=False)
            return data.user.status

    async def redeem() -> None:
        async with factory() as db:
            await PasswordLinkService(db, sessions=_sessions(db)).redeem(
                raw, CANDIDATE, datetime.now(UTC)
            )

    deactivating = asyncio.create_task(deactivate())
    await asyncio.wait_for(holding.wait(), timeout=10)
    redeeming = asyncio.create_task(redeem())
    await asyncio.sleep(0.5)
    assert not redeeming.done()
    release.set()

    status = await asyncio.wait_for(deactivating, timeout=10)
    with pytest.raises(LinkUnusableError):
        await asyncio.wait_for(redeeming, timeout=10)
    assert status == "inactive"
    assert (await reload_user(audit_db, user.id)).credential_version > version
