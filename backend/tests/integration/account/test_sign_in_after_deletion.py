"""A sign-in that resumes after its account was deleted starts nothing (both tiers).

Password and Google sign-in read the account, then take time (the password hash, or the
rest of the request) before they write. If an administrator deactivates and deletes the
account in that gap, the sign-in must refuse with its usual answer, start no session,
store no sign-in source and write nothing personal back over the anonymised row: no
Google Email, and no Google link for the auto-link branch. The pause comes from a
``PasswordHasher`` or ``UserRepository`` subclass handed to the service's constructor;
the administrator's writes run on their own session; nothing in ``app`` is patched.
"""

import secrets
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any

import pytest
from pydantic import SecretStr
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.passwords import PasswordHasher
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import AccountSession, User
from app.modules.account.repository import UserRepository
from app.modules.account.service import (
    GoogleLoginRejectedError,
    InvalidCredentialsError,
    SessionService,
    SourceInfo,
    UserAdminService,
    UserDeletionService,
)
from app.modules.account.service.google import GoogleLoginService
from app.modules.account.service.google_flow import GoogleFlowResult
from app.modules.account.service.lockout import LoginLockoutService
from app.modules.account.service.login import PasswordLoginService
from app.oidc.google import GoogleIdentity
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import PLAIN, add_user, reload_user
from tests.support.google_link import google_records
from tests.support.lockout import FakeLoginFailureStore

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
NOW = datetime(2026, 12, 7, 3, 0, tzinfo=UTC)
SOURCE = SourceInfo(address="203.0.113.7", user_agent="pytest")
ANN = "ann@example.com"

Pause = Callable[[], Awaitable[None]]


def _sessions(db: AsyncSession) -> SessionService:
    return SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


def _deleting(db: AsyncSession, admin: User, target: uuid.UUID) -> Pause:
    """Return a pause that deactivates and deletes ``target`` on its own session."""
    principal = Principal(user_id=admin.id, session_id=admin.id, role="super_admin")
    factory = async_sessionmaker(db.bind, expire_on_commit=False)

    async def run() -> None:
        async with factory() as own:
            sessions = _sessions(own)
            await UserAdminService(own, sessions=sessions, mail_configured=False).set_status(
                principal, target, active=False
            )
            await UserDeletionService(own, sessions=sessions).delete(principal, target)

    return run


async def _session_count(db: AsyncSession, user_id: uuid.UUID) -> int:
    query = (
        select(func.count()).select_from(AccountSession).where(AccountSession.user_id == user_id)
    )
    return int((await db.execute(query)).scalar_one())


async def _assert_deleted_untouched(db: AsyncSession, user_id: uuid.UUID) -> None:
    stored = await reload_user(db, user_id)
    assert stored.anonymized_at is not None
    assert (stored.name, stored.email) == ("已刪除的使用者", f"deleted-{user_id}@invalid")
    assert (stored.google_subject, stored.google_email, stored.hashed_password) == (
        None,
        None,
        None,
    )
    assert await _session_count(db, user_id) == 0


class PausingHasher(PasswordHasher):
    """Runs ``pause`` while the password is being verified, then verifies."""

    def __init__(self, pause: Pause) -> None:
        super().__init__()
        self._pause = pause

    async def verify(self, hashed: str, raw: str) -> bool:
        await self._pause()
        return await super().verify(hashed, raw)


async def test_a_password_sign_in_resumed_after_the_deletion_starts_nothing(
    audit_db: AsyncSession,
) -> None:
    admin = await add_user(audit_db, email="admin@example.com", role="super_admin")
    ann_id = (await add_user(audit_db, email=ANN)).id
    factory = async_sessionmaker(audit_db.bind, expire_on_commit=False)

    async with factory() as db:
        service = PasswordLoginService(
            db,
            _sessions(db),
            LoginLockoutService(FakeLoginFailureStore(), secrets.token_bytes(32)),
            hasher=PausingHasher(_deleting(audit_db, admin, ann_id)),
        )
        with pytest.raises(InvalidCredentialsError):
            await service.login(ANN, PLAIN, SOURCE, NOW)

    await _assert_deleted_untouched(audit_db, ann_id)


class PausingUsers(UserRepository):
    """Runs ``pause`` right after the Google lookup that ``method`` names."""

    def __init__(self, session: AsyncSession, method: str, pause: Pause) -> None:
        super().__init__(session)
        self._method, self._pause = method, pause

    async def get_by_google_subject(self, subject: str) -> User | None:
        found = await super().get_by_google_subject(subject)
        if self._method == "subject":
            await self._pause()
        return found

    async def get_by_email(self, normalized: str) -> User | None:
        found = await super().get_by_email(normalized)
        if self._method == "email":
            await self._pause()
        return found


class _Flow:
    """Stands in for ``GoogleOidcFlow`` once Google has verified the person."""

    async def identify(self, *_: Any, **__: Any) -> GoogleFlowResult:
        identity = GoogleIdentity(subject="google-sub-1", email=ANN, email_verified=True)
        return GoogleFlowResult(
            identity=identity,
            binding=None,
            display_email="ann@gmail.example",
            recorded_email="ann@gmail.example",
        )


@pytest.mark.parametrize("branch", ["subject", "email"], ids=["linked", "auto-link"])
async def test_a_google_sign_in_resumed_after_the_deletion_writes_nothing(
    audit_db: AsyncSession, branch: str
) -> None:
    admin = await add_user(audit_db, email="admin@example.com", role="super_admin")
    linked = "google-sub-1" if branch == "subject" else None
    ann_id = (await add_user(audit_db, email=ANN, google_subject=linked)).id
    factory = async_sessionmaker(audit_db.bind, expire_on_commit=False)

    async with factory() as db:
        service = GoogleLoginService(
            db,
            _sessions(db),
            _Flow(),  # type: ignore[arg-type]
            users=PausingUsers(db, branch, _deleting(audit_db, admin, ann_id)),
        )
        with pytest.raises(GoogleLoginRejectedError):
            await service.complete("code", "state", "cookie", SOURCE, NOW)

    await _assert_deleted_untouched(audit_db, ann_id)
    assert await google_records(audit_db, ann_id) == []
