"""Two system administrators deleting one account at once (spec 06-01-S69, task 3.3).

Both requests have passed authorization. Request X locks the target, then lets request Y
start on its own session while X still holds the lock; only then does X carry on. The
services are built directly with real repositories; the pause is a ``UserRepository``
subclass handed to X's constructor, never a replaced object of the app.

Y waits for X's lock on both databases: a PostgreSQL row lock, or SQLite's busy handler
for the database write lock, and the hold stays well inside SQLite's 5-second busy
timeout. Once X commits, Y re-reads an account that is already deleted and returns
without writing (M4), so both calls succeed and the code is issued once. A repeated
deletion through the API is the same path.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import User
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AccountRowLock
from app.modules.account.service import SessionService, UserDeletionService
from app.modules.account.service.account_gate import AccountWriteGate
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_user, reload_user
from tests.support.users import admin, audit_rows, user_path

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
HOLD_SECONDS = 0.5


class HoldingTarget(AccountRowLock):
    """Runs ``while_locked`` right after the target is locked, then carries on."""

    def __init__(self, session: AsyncSession, while_locked: Callable[[], Awaitable[None]]):
        super().__init__(session)
        self._while_locked = while_locked

    async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
        """Lock as usual, then hand control to ``while_locked`` before returning."""
        locked = await super().acquire(user_id)
        await self._while_locked()
        return locked


def _principal(user: User) -> Principal:
    return Principal(user_id=user.id, session_id=user.id, role="super_admin")


async def test_two_deletions_at_once_both_succeed_and_delete_once(
    audit_db: AsyncSession,
) -> None:
    """[06-01-S69] Both calls succeed; one code, one ``deleted`` record."""
    a1 = await add_user(audit_db, email="a1@example.com", role="super_admin")
    a2 = await add_user(audit_db, email="a2@example.com", role="super_admin")
    x = await add_user(audit_db, email="x@example.com", is_active=False)
    factory = async_sessionmaker(audit_db.bind, expire_on_commit=False)
    issued: list[str] = []
    second: list[asyncio.Task[None]] = []

    def drawing() -> str:
        code = f"C{len(issued) + 2}2345"
        issued.append(code)
        return code

    async def a2_deletes() -> None:
        async with factory() as db:
            sessions = SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
            await UserDeletionService(db, sessions=sessions, code_source=drawing).delete(
                _principal(a2), x.id
            )

    async def start_a2_and_wait() -> None:
        second.append(asyncio.create_task(a2_deletes()))
        await asyncio.sleep(HOLD_SECONDS)

    async with factory() as db:
        sessions = SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
        await UserDeletionService(
            db,
            sessions=sessions,
            code_source=drawing,
            gate=AccountWriteGate(db, lock=HoldingTarget(db, start_a2_and_wait)),
        ).delete(_principal(a1), x.id)
    (late,) = await asyncio.gather(*second, return_exceptions=True)

    assert late is None, late
    stored = await reload_user(audit_db, x.id)
    assert issued == [stored.anonymized_code]
    assert [e.action for e in await audit_rows(audit_db, x.id)] == ["user.deleted"]


async def test_deleting_a_deleted_account_again_changes_nothing(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S81] ``204`` with no body; the code and the one record stay."""
    browser, _ = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email="ann@example.com", is_active=False)
    first = await browser.request("DELETE", user_path(b.id), csrf=True)
    code = (await reload_user(audit_db, b.id)).anonymized_code

    again = await browser.request("DELETE", user_path(b.id), csrf=True)

    assert first.status_code == 204, first.text
    assert (again.status_code, again.content) == (204, b"")
    assert code is not None
    assert (await reload_user(audit_db, b.id)).anonymized_code == code
    assert [e.action for e in await audit_rows(audit_db, b.id)] == ["user.deleted"]
