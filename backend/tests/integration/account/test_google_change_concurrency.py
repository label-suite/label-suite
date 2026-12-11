"""A change of the linked Google account racing another write (design D17, both tiers).

``GoogleAccountChangeService.complete`` reads the account and looks the new Google
account up, then locks the row with ``lock_for_sign_in`` before writing. Another request
committing in that gap must not be written over: a password changed on another device,
a deactivation, or a deactivation and deletion make the lock miss (``409``, nothing
written); another account linking the same new Google account first hits the unique
Google link (``400``, nothing written). The pause is a ``UserRepository`` subclass
handed to the service's constructor; the other request runs on its own session and
commits within SQLite's busy timeout; nothing in ``app`` is patched.
"""

import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.passwords import PasswordHasher
from app.core.tokens import AccessTokenCodec
from app.modules.account.models import User
from app.modules.account.repository import UserRepository
from app.modules.account.service import (
    AccountUpdateConflictError,
    GoogleChangeFailedError,
    SessionService,
    SourceInfo,
    UserAdminService,
    UserDeletionService,
)
from tests.factories.accounts import add_user, reload_user, sessions_of
from tests.support.google_link import (
    KEYS,
    NEW_SUB,
    OLD_SUB,
    direct_change,
    google_records,
    principal_of,
)
from tests.support.google_oidc import FakeGoogle
from tests.support.locked import locked

pytestmark = pytest.mark.integration

T0 = datetime(2026, 12, 7, 6, 32, 41, tzinfo=UTC)
SOURCE = SourceInfo(address="203.0.113.7", user_agent="pytest")

Pause = Callable[[], Awaitable[None]]


class PausingUsers(UserRepository):
    """Runs ``pause`` once, right after the service looks the new Google account up."""

    def __init__(self, session: AsyncSession, pause: Pause) -> None:
        super().__init__(session)
        self._pause: Pause | None = pause

    async def get_by_google_subject(self, subject: str) -> User | None:
        found = await super().get_by_google_subject(subject)
        if self._pause is not None:
            pause, self._pause = self._pause, None
            await pause()
        return found


def _sessions(db: AsyncSession) -> SessionService:
    return SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


def _interference(audit_db: AsyncSession, case: str, user_id: uuid.UUID, admin: User) -> Pause:
    """Return the other request's commit for ``case``, on its own session."""
    factory = async_sessionmaker(audit_db.bind, expire_on_commit=False)
    principal = Principal(user_id=admin.id, session_id=admin.id, role="super_admin")

    async def run() -> None:
        async with factory() as own:
            if case == "password changed":
                hashed = await PasswordHasher().hash("Another-Pass-9")
                await own.execute(
                    update(User).where(User.id == user_id).values(hashed_password=hashed)
                )
                await own.commit()
                return
            if case == "linked elsewhere":
                await own.execute(
                    update(User)
                    .where(User.email == "other@example.com")
                    .values(google_subject=NEW_SUB)
                )
                await own.commit()
                return
            sessions = _sessions(own)
            await UserAdminService(own, sessions=sessions, mail_configured=False).set_status(
                principal, user_id, active=False
            )
            if case == "deactivated and deleted":
                await UserDeletionService(own, sessions=sessions).delete(principal, user_id)

    return run


async def _setup(audit_db: AsyncSession) -> tuple[User, User, uuid.UUID, str | None]:
    admin = await add_user(audit_db, email="admin@example.com", role="super_admin")
    user = await add_user(audit_db, google_subject=OLD_SUB)
    await add_user(audit_db, email="other@example.com")
    sessions = _sessions(audit_db)
    issued = await sessions.start(await locked(audit_db, user), SOURCE, T0)
    await audit_db.commit()
    return admin, user, issued.session_id, user.hashed_password


@pytest.mark.parametrize("case", ["password changed", "deactivated", "deactivated and deleted"])
async def test_a_change_resumed_after_another_write_is_a_conflict_and_writes_nothing(
    audit_db: AsyncSession, google: FakeGoogle, tmp_path: Path, case: str
) -> None:
    """Spec「更換時帳號剛被改過、停用或刪除」: 409; the link, password and sessions stay."""
    admin, user, session_id, hashed = await _setup(audit_db)
    user_id = user.id
    google.subject, google.email = NEW_SUB, "new.name@gmail.com"
    factory = async_sessionmaker(audit_db.bind, expire_on_commit=False)

    async with factory() as db:
        users = PausingUsers(db, _interference(audit_db, case, user_id, admin))
        with pytest.raises(AccountUpdateConflictError):
            await direct_change(
                db, tmp_path, google, principal_of(user_id, session_id), T0, users=users
            )

    stored = await reload_user(audit_db, user_id)
    assert await google_records(audit_db) == []
    sessions = await sessions_of(audit_db, user_id)
    if case == "deactivated and deleted":
        assert stored.anonymized_at is not None
        assert (stored.google_subject, stored.google_email) == (None, None)
        assert all(s.revoked_at is not None for s in sessions)
        return
    assert (stored.google_subject, stored.google_email) == (OLD_SUB, None)
    if case == "password changed":
        assert stored.credential_version == 0
        assert await PasswordHasher().verify(stored.hashed_password or "", "Another-Pass-9")
        assert all(s.revoked_at is None for s in sessions)
    else:
        assert stored.credential_version == 1
        assert stored.hashed_password == hashed
        assert stored.is_active is False


async def test_another_account_linking_the_new_google_account_first_wins(
    audit_db: AsyncSession, google: FakeGoogle, tmp_path: Path
) -> None:
    """Spec: the unique Google link refuses the later write with the one 400."""
    admin, user, session_id, hashed = await _setup(audit_db)
    user_id = user.id
    google.subject, google.email = NEW_SUB, "new.name@gmail.com"
    factory = async_sessionmaker(audit_db.bind, expire_on_commit=False)

    async with factory() as db:
        users = PausingUsers(db, _interference(audit_db, "linked elsewhere", user_id, admin))
        with pytest.raises(GoogleChangeFailedError):
            await direct_change(
                db, tmp_path, google, principal_of(user_id, session_id), T0, users=users
            )

    stored = await reload_user(audit_db, user_id)
    assert (stored.google_subject, stored.hashed_password) == (OLD_SUB, hashed)
    assert all(s.revoked_at is None for s in await sessions_of(audit_db, user_id))
    other = await UserRepository(audit_db).get_by_email("other@example.com")
    assert other is not None and other.google_subject == NEW_SUB
    assert await google_records(audit_db) == []
