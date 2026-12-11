"""Two system administrators deactivating each other at once (spec 06-01-S41, task 3.2).

Both requests have passed authorization. Request X locks the active administrators and
then lets request Y start, on its own session, while X still holds the lock; only then
does X finish. The services are built directly with real repositories; the pause is a
``ManagedUserRepository`` subclass handed to X's constructor, never a replaced object of
the app. No Seeder admin exists (technical default T9).

Y waits for X's lock on both databases: a PostgreSQL row lock, or SQLite's busy handler
(the driver's 5-second default) for the database write lock. Once X commits, Y counts
the remaining active administrators again and is refused with ``ACCOUNT_LAST_ADMIN``.
Only a wait longer than SQLite's busy timeout would end in ``ACCOUNT_UPDATE_CONFLICT``
instead; either way only one deactivation succeeds.
"""

import asyncio
import uuid
from collections.abc import Awaitable, Callable

import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import User
from app.modules.account.repository.account_lock import AsyncLockPause, LockPoint
from app.modules.account.service import LastAdminError, SessionService, UserAdminService
from app.modules.account.service.account_gate import AccountWriteGate
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_user, reload_user

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
HOLD_SECONDS = 0.5


def _service(db: AsyncSession, pause: AsyncLockPause | None = None) -> UserAdminService:
    sessions = SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    gate = AccountWriteGate(db, pause=pause)
    return UserAdminService(db, sessions=sessions, mail_configured=False, gate=gate)


def _holding_admins(while_locked: Callable[[], Awaitable[None]]) -> AsyncLockPause:
    """Run ``while_locked`` right after the administrators are locked, then carry on."""

    async def pause(point: LockPoint, _user_id: uuid.UUID) -> None:
        if point == "before_target":
            await while_locked()

    return pause


def _principal(user: User) -> Principal:
    return Principal(user_id=user.id, session_id=user.id, role="super_admin")


async def test_only_one_of_two_crossed_deactivations_succeeds(audit_db: AsyncSession) -> None:
    """[06-01-S41] Only one succeeds; the platform keeps one active system administrator."""
    a = await add_user(audit_db, email="a@example.com", role="super_admin")
    b = await add_user(audit_db, email="b@example.com", role="super_admin")
    factory = async_sessionmaker(audit_db.bind, expire_on_commit=False)
    second: list[asyncio.Task[object]] = []

    async def b_deactivates_a() -> object:
        async with factory() as db:
            return await _service(db).set_status(_principal(b), a.id, active=False)

    async def start_b_and_wait() -> None:
        second.append(asyncio.create_task(b_deactivates_a()))
        await asyncio.sleep(HOLD_SECONDS)

    async with factory() as db:
        first = await _service(db, _holding_admins(start_b_and_wait)).set_status(
            _principal(a), b.id, active=False
        )
    (late,) = await asyncio.gather(*second, return_exceptions=True)

    assert first.user.status == "inactive"
    assert isinstance(late, LastAdminError), late
    states = {(await reload_user(audit_db, u.id)).is_active for u in (a, b)}
    assert states == {True, False}
    assert (await reload_user(audit_db, a.id)).is_active is True
