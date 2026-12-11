"""Self-service writes and refresh that resume after a deletion write nothing (both tiers).

The caller passed authorization while active; then, either before the service reads the
account or right after, an administrator deactivates and deletes it on another session.
Changing the password, submitting a new Email, finishing a Google link and refreshing the
session must all be refused and leave the anonymised row exactly as the deletion left
it: no password hash, pending Email, Google link or Google Email written back, no
refresh token consumed or issued. The pauses come from subclasses handed to the
services' constructors; nothing in ``app`` is patched.
"""

import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from pydantic import SecretStr
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import AuthenticationRequiredError, Principal
from app.core.celery_app import create_celery_app
from app.core.passwords import PasswordHasher
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.mail import MailService
from app.modules.account.models import (
    AccountEmailChangeRequest,
    AccountRefreshToken,
    User,
)
from app.modules.account.repository import LockedAccount, UserRepository
from app.modules.account.repository.account_lock import AccountRowLock
from app.modules.account.service import (
    AccountUpdateConflictError,
    GoogleLinkFailedError,
    SessionInvalidError,
    SessionService,
    SourceInfo,
    UserAdminService,
    UserDeletionService,
)
from app.modules.account.service.account_gate import AccountWriteGate
from app.modules.account.service.email_change import EmailChangePolicy, EmailChangeService
from app.modules.account.service.email_change_limit import EmailChangeLimitService
from app.modules.account.service.email_change_mail import EmailChangeMailComposer
from app.modules.account.service.google_flow import GoogleFlowResult
from app.modules.account.service.google_link import GoogleLinkService
from app.modules.account.service.password_change import PasswordChangeService
from app.modules.account.service.reauth_limit import ReauthLimitService
from app.oidc.google import GoogleIdentity
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import PLAIN, add_user
from tests.support.locked import locked
from tests.support.lockout import FakeLoginFailureStore
from tests.support.registration import PUBLIC_BASE_URL, mail_settings

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
NOW = datetime(2026, 12, 7, 3, 0, tzinfo=UTC)
SOURCE = SourceInfo(address="203.0.113.7", user_agent="pytest")
Pause = Callable[[], Awaitable[None]]
WHEN = ["before", "after"]


def _sessions(db: AsyncSession) -> SessionService:
    return SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


def _reauth() -> ReauthLimitService:
    return ReauthLimitService(FakeLoginFailureStore(), KEYS.reauth_limit, PasswordHasher())


class _World:
    """An administrator, the caller Ann with a session, and the deletion of Ann."""

    def __init__(self, db: AsyncSession, admin: User, ann: User, session_id: uuid.UUID):
        self.factory = async_sessionmaker(db.bind, expire_on_commit=False)
        self.ann_id, self.session_id = ann.id, session_id
        self.caller = Principal(user_id=ann.id, session_id=session_id, role="user")
        self._admin = Principal(user_id=admin.id, session_id=admin.id, role="super_admin")
        self.after_deletion: tuple[Any, ...] | None = None

    async def delete_ann(self) -> None:
        async with self.factory() as own:
            sessions = _sessions(own)
            await UserAdminService(own, sessions=sessions, mail_configured=False).set_status(
                self._admin, self.ann_id, active=False
            )
            await UserDeletionService(own, sessions=sessions).delete(self._admin, self.ann_id)
        self.after_deletion = await self.state()

    async def state(self) -> tuple[Any, ...]:
        """Everything a resumed write could touch, freshly read on its own session."""
        async with self.factory() as own:
            user = (await own.execute(select(User).where(User.id == self.ann_id))).scalar_one()
            counts = [
                int((await own.execute(query)).scalar_one())
                for query in (
                    select(func.count()).select_from(AccountEmailChangeRequest),
                    select(func.count()).select_from(AccountRefreshToken),
                    select(func.count())
                    .select_from(AccountRefreshToken)
                    .where(AccountRefreshToken.consumed_at.is_not(None)),
                )
            ]
            return (
                user.name,
                user.email,
                user.hashed_password,
                user.google_subject,
                user.google_email,
                user.credential_version,
                *counts,
            )


async def _world(db: AsyncSession) -> tuple[_World, str]:
    admin = await add_user(db, email="admin@example.com", role="super_admin")
    ann = await add_user(db, email="ann@example.com", name="Ann Lin")
    issued = await _sessions(db).start(await locked(db, ann), SOURCE, NOW)
    await db.commit()
    return _World(db, admin, ann, issued.session_id), issued.refresh_token


class PausingUsers(UserRepository):
    """Runs ``pause`` before or after the first ``get_by_id``."""

    def __init__(self, session: AsyncSession, when: str, pause: Pause) -> None:
        super().__init__(session)
        self._when, self._pause = when, pause
        self._paused = False

    async def get_by_id(self, user_id: uuid.UUID, *, fresh: bool = False) -> User | None:
        first = not self._paused
        self._paused = True
        if first and self._when == "before":
            await self._pause()
        found = await super().get_by_id(user_id, fresh=fresh)
        if first and self._when == "after":
            await self._pause()
        return found


REFUSED = {"before": AuthenticationRequiredError, "after": AccountUpdateConflictError}


@pytest.mark.parametrize("when", WHEN)
async def test_a_password_change_after_the_deletion_writes_nothing(
    audit_db: AsyncSession, when: str
) -> None:
    world, _ = await _world(audit_db)
    async with world.factory() as db:
        service = PasswordChangeService(
            db,
            sessions=_sessions(db),
            reauth=_reauth(),
            users=PausingUsers(db, when, world.delete_ann),
        )
        with pytest.raises(REFUSED[when]):
            await service.change(world.caller, PLAIN, "New-Horse-8", NOW)

    assert await world.state() == world.after_deletion


@pytest.mark.parametrize("when", WHEN)
async def test_an_email_change_after_the_deletion_writes_nothing(
    audit_db: AsyncSession, tmp_path: Path, when: str
) -> None:
    world, _ = await _world(audit_db)
    settings = mail_settings(tmp_path)
    store = FakeLoginFailureStore()
    async with world.factory() as db:
        service = EmailChangeService(
            db,
            policy=EmailChangePolicy(),
            reauth=_reauth(),
            limit=EmailChangeLimitService(store, KEYS.email_change_limit),
            composer=EmailChangeMailComposer(PUBLIC_BASE_URL),
            mail=MailService(settings, create_celery_app(settings)),
            users=PausingUsers(db, when, world.delete_ann),
        )
        with pytest.raises(REFUSED[when]):
            await service.submit(world.caller, "ann.new@example.com", PLAIN, NOW)

    assert await world.state() == world.after_deletion


class _LinkFlow:
    """Stands in for ``GoogleOidcFlow`` once Google has verified a link flow."""

    async def identify(self, *_: Any, **__: Any) -> GoogleFlowResult:
        identity = GoogleIdentity(
            subject="google-sub-1", email="ann@gmail.example", email_verified=True
        )
        return GoogleFlowResult(
            identity=identity,
            binding=None,
            display_email="ann@gmail.example",
            recorded_email="ann@gmail.example",
        )


@pytest.mark.parametrize("when", WHEN)
async def test_a_google_link_after_the_deletion_writes_nothing(
    audit_db: AsyncSession, when: str
) -> None:
    world, _ = await _world(audit_db)
    refused = {"before": GoogleLinkFailedError, "after": AccountUpdateConflictError}[when]
    async with world.factory() as db:
        service = GoogleLinkService(
            db,
            flow=_LinkFlow(),  # type: ignore[arg-type]
            sessions=_sessions(db),
            reauth=_reauth(),
            users=PausingUsers(db, when, world.delete_ann),
        )
        with pytest.raises(refused):
            await service.complete(world.caller, "code", "state", "cookie", NOW)

    assert await world.state() == world.after_deletion


class PausingLock(AccountRowLock):
    """Runs ``pause`` right before the account write gate locks the account."""

    def __init__(self, db: AsyncSession, pause: Pause) -> None:
        super().__init__(db)
        self._pause = pause

    async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
        await self._pause()
        return await super().acquire(user_id)


class PausingSessions(SessionService):
    """Runs ``pause`` between the refresh lookup and the lock that follows it."""

    def __init__(self, db: AsyncSession, pause: Pause) -> None:
        gate = AccountWriteGate(db, lock=PausingLock(db, pause))
        super().__init__(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf, gate=gate)


async def test_a_refresh_after_the_deletion_rotates_nothing(audit_db: AsyncSession) -> None:
    """``401``; the old token stays unconsumed and no new one is issued."""
    world, raw = await _world(audit_db)
    async with world.factory() as db:
        with pytest.raises(SessionInvalidError):
            await PausingSessions(db, world.delete_ann).refresh(raw, NOW)

    assert await world.state() == world.after_deletion
