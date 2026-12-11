"""Email-and-password sign-in and the sign-in page options (spec ``account-login``)."""

from datetime import datetime
from typing import Annotated, final

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.db import get_db
from app.core.email_identity import EmailTooLongError, normalize_email
from app.core.passwords import PasswordHasher
from app.modules.account.repository import Credentials, UserRepository
from app.modules.account.schemas import LoginOptionsData
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    may_sign_in,
    sealed_service,
)
from app.modules.account.service.errors import InvalidCredentialsError
from app.modules.account.service.lockout import LoginLockoutService, get_login_lockout_service
from app.modules.account.service.session import (
    IssuedSession,
    SessionService,
    SourceInfo,
    get_session_service,
)

__all__ = [
    "LoginOptionsService",
    "PasswordLoginService",
    "get_login_options_service",
    "get_password_login_service",
]


@final
@sealed_service
class PasswordLoginService:
    """Signs in with Email and password; owns the sign-in transaction.

    Args:
        db: The request's session.
        sessions: Starts the session on success.
        lockout: Admits or refuses the attempt before the account is looked up.
        hasher: Verifies the password; a default ``PasswordHasher`` when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        sessions: SessionService,
        lockout: LoginLockoutService,
        hasher: PasswordHasher | None = None,
        *,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._users = UserRepository(db)
        self._sessions = sessions
        self._lockout = lockout
        self._hasher = hasher or PasswordHasher()

    async def login(
        self, email: str, password: str, source: SourceInfo, now: datetime
    ) -> IssuedSession:
        """Start a session when the Email and password belong to an account that may sign in.

        Every failure costs one full password verification, so timing does not tell an
        unknown Email from a wrong password. The lockout decides first, before the
        account is looked up, so a locked answer never depends on the account.

        Side effects:
            Counts the attempt in the lockout store before anything else. On success,
            locks the account if its credentials are still the ones verified, adds a
            session and its first refresh token, commits, then clears the count.

        Raises:
            LoginLockedError: This Email and source address are locked; nothing was
                read or verified.
            InvalidCredentialsError: Unknown Email, Email over 254 characters once
                normalised, no local password, wrong password, inactive or anonymised
                account, or one deactivated, deleted or given new credentials while the
                password was being verified; the same error for all of them.
        """
        ticket = await self._lockout.admit(email, source.address)
        try:
            normalized = normalize_email(email)
        except EmailTooLongError:
            await self._hasher.verify_dummy(password)
            raise InvalidCredentialsError from None
        user = await self._users.get_by_email(normalized)
        if user is None or user.hashed_password is None:
            await self._hasher.verify_dummy(password)
            raise InvalidCredentialsError
        matches = await self._hasher.verify(user.hashed_password, password)
        if not matches or not may_sign_in(user):
            raise InvalidCredentialsError
        requirement = AccountRequirement(state="may_sign_in", credentials=Credentials.of(user))
        try:
            account = await self._gate.enter(user.id, requirement)
        except AccountGateRefused:
            await self._db.rollback()
            raise InvalidCredentialsError from None
        issued = await self._sessions.start(account, source, now)
        await self._db.commit()
        await self._lockout.succeeded(ticket)
        return issued


class LoginOptionsService:
    """Reports the sign-in page switches; reads only the settings, never the database.

    Args:
        settings: The running app's settings.
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def get(self) -> LoginOptionsData:
        """Return whether self-registration (a mail service) and Google are available."""
        return LoginOptionsData(
            self_registration_enabled=self._settings.mail_configured(),
            google_enabled=self._settings.google_configured(),
        )


def get_password_login_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
    lockout: Annotated[LoginLockoutService, Depends(get_login_lockout_service)],
) -> PasswordLoginService:
    """FastAPI dependency: a ``PasswordLoginService`` over the request's session."""
    return PasswordLoginService(db, sessions, lockout)


def get_login_options_service(request: Request) -> LoginOptionsService:
    """FastAPI dependency: a ``LoginOptionsService`` over ``app.state.settings``."""
    return LoginOptionsService(request.app.state.settings)
