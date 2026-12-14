"""Changing the caller's password, or setting a first one (spec ``account-password-change``).

With a local password the current one is checked first, under the per-session attempt
limit and never through the sign-in lockout (spec 01-04 Q15, Q38). Without one, the
current password is not asked for and nothing is counted (spec 01-04 Q14, Q39). The new
password is hashed only after that check, then one transaction stores it with a
conditional ``UPDATE``, invalidates the account's unused one-time password links, cancels
its pending Email change and ends every other session. ``credential_version`` stays the
same, so this device's access token keeps working (system-design D1); every step happens
or none does (01-05-S21).
"""

from datetime import datetime
from typing import Annotated, final

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthenticationRequiredError, Principal
from app.core.db import get_db
from app.core.passwords import PasswordHasher
from app.modules.account.repository import (
    Credentials,
    EmailChangeRequestRepository,
    PasswordTokenRepository,
    UserRepository,
)
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    may_sign_in,
    sealed_service,
)
from app.modules.account.service.errors import AccountUpdateConflictError
from app.modules.account.service.reauth_limit import (
    ReauthLimitService,
    get_reauth_limit_service,
)
from app.modules.account.service.session import (
    SessionRevocation,
    SessionService,
    get_session_service,
)

__all__ = ["PasswordChangeService", "get_password_change_service"]


@final
@sealed_service
class PasswordChangeService:
    """Changes or sets the caller's local password; owns the transaction.

    Args:
        db: The request's session.
        sessions: Ends the other sessions in the same transaction.
        reauth: Checks the current password under the per-session attempt limit.
        hasher: Hashes the new password; a ``PasswordHasher`` when omitted.
        users: Reads and updates the account; over ``db`` when omitted.
        tokens: Invalidates the one-time password links; over ``db`` when omitted.
        email_changes: Cancels the pending Email change; over ``db`` when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        sessions: SessionRevocation,
        reauth: ReauthLimitService,
        hasher: PasswordHasher | None = None,
        users: UserRepository | None = None,
        tokens: PasswordTokenRepository | None = None,
        email_changes: EmailChangeRequestRepository | None = None,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._sessions = sessions
        self._reauth = reauth
        self._hasher = hasher or PasswordHasher()
        self._users = users or UserRepository(db)
        self._tokens = tokens or PasswordTokenRepository(db)
        self._email_changes = email_changes or EmailChangeRequestRepository(db)
        self._gate = AccountWriteGate(db, pause=pause)

    async def change(
        self,
        principal: Principal,
        current_password: str | None,
        new_password: str,
        now: datetime,
    ) -> None:
        """Store ``new_password`` for the caller and end their other sessions.

        Args:
            principal: The caller; the account and the session to keep.
            current_password: Checked only when the account has a local password.
            new_password: Already validated against the composition rule.
            now: When the links and sessions end.

        Side effects:
            Commits the new hash, the invalidated links, the cancelled pending Email
            change and the ended sessions together; on any failure rolls back, so none of
            them is written.

        Raises:
            AuthenticationRequiredError: The account vanished, was deactivated or was
                deleted after authorization.
            ReauthLimitedError: This session has used up its current-password attempts.
            CurrentPasswordInvalidError: The account has a local password and the current
                one is missing or wrong.
            AccountUpdateConflictError: Another request changed the password or the
                credential version after it was read, or the account was deactivated or
                deleted since; nothing is written.
        """
        user = await self._users.get_by_id(principal.user_id, fresh=True)
        if user is None or not may_sign_in(user):
            raise AuthenticationRequiredError
        user_id = user.id
        read = Credentials.of(user)
        if read.hashed_password is not None:
            await self._reauth.verify_current_password(
                principal, read.hashed_password, current_password
            )
        new_hash = await self._hasher.hash(new_password)
        try:
            try:
                account = await self._gate.enter(
                    user_id, AccountRequirement(state="may_sign_in", credentials=read)
                )
            except AccountGateRefused:
                raise AccountUpdateConflictError from None
            await self._users.set_password(account, new_hash, bump=False)
            await self._tokens.invalidate_open_for_user(account, now)
            await self._email_changes.delete_for_user(account)
            await self._sessions.revoke_others(account, principal.session_id, now)
            await self._db.commit()
        except BaseException:
            await self._db.rollback()
            raise


def get_password_change_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
    reauth: Annotated[ReauthLimitService, Depends(get_reauth_limit_service)],
) -> PasswordChangeService:
    """FastAPI dependency: a ``PasswordChangeService`` over the request's session."""
    return PasswordChangeService(db, sessions=sessions, reauth=reauth)
