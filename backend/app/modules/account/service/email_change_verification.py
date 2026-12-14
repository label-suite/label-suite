"""Using an Email-change link (email-change system-design D5–D8).

``EmailChangeVerificationService.verify`` owns one transaction: find the pending change
by its token without writing, enter the account write gate (``may_sign_in``: it locks
the account's ``users`` row and re-reads it), take the pending change with a conditional
``DELETE`` (the token matches and has not expired), check the new Email is neither the
account's own nor another account's, change the Email through ``UserRepository.change_email``,
which raises the credential version from the value read inside the lock, invalidate the
account's unused one-time password links, revoke every session without recording a
logout, find out whether this device's refresh token belongs to the account, and commit.
The ``users`` row is locked before the pending change, the same order as submitting a new
Email and every credential change, so two of them never wait on each other in a cycle.
The account's ``account.profile.edit`` cell is asked about after the gate and before the
Email changes; a closed or missing cell is the same ``LinkUnusableError`` and rolls back,
so the pending change and its link survive until the cell is opened again. Any failure
rolls everything back, so the pending change and its link stay usable and the landing
page can retry with the same link (spec 01-04 Q49).

Every reason a link cannot be used is the same ``LinkUnusableError`` (spec 01-04 Q19,
Q30), including an account the gate finds missing, deactivated or deleted. A change to
the account committed before the lock is seen inside it, so there is no conflict case.
Whether mail is configured is not read, so a link mailed before the mail service was
removed still works (Q22). The device's refresh cookie decides only whether this
device's cookies are cleared; it never authorizes anything.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, final

from fastapi import Depends
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import Authorizer, get_authorizer
from app.core.db import get_db
from app.core.permissions import PermissionKey
from app.core.tokens import hash_token
from app.modules.account.repository import (
    EmailChangeRequestRepository,
    PasswordTokenRepository,
    RefreshTokenRepository,
    UserRepository,
)
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    sealed_service,
)
from app.modules.account.service.errors import LinkUnusableError
from app.modules.account.service.session import (
    SessionRevocation,
    SessionService,
    get_session_service,
)

__all__ = [
    "EmailChangeVerificationService",
    "EmailChangeVerified",
    "get_email_change_verification_service",
]


@dataclass(frozen=True)
class EmailChangeVerified:
    """What a successful link use means for the device that posted it.

    Attributes:
        this_device_signed_out: Whether this device's refresh token belonged to the
            account whose Email changed, so its sign-in cookies are to be cleared.
    """

    this_device_signed_out: bool


@final
@sealed_service
class EmailChangeVerificationService:
    """Changes an account's Email with the link from the verification mail.

    Args:
        db: The request's session; committed or rolled back here.
        sessions: Revokes every session of the account; it stages the update and
            leaves the commit to this service.
        authorizer: Tells whether the account's system role has the edit cell on.
        users: Looks Emails up and changes the account's Email; over ``db`` when omitted.
        requests: Reads and takes the pending change; over ``db`` when omitted.
        tokens: Invalidates the one-time password links; over ``db`` when omitted.
        refresh_tokens: Tells whose session this device's refresh token is; over
            ``db`` when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        sessions: SessionRevocation,
        authorizer: Authorizer,
        users: UserRepository | None = None,
        requests: EmailChangeRequestRepository | None = None,
        tokens: PasswordTokenRepository | None = None,
        refresh_tokens: RefreshTokenRepository | None = None,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._sessions = sessions
        self._authorizer = authorizer
        self._users = users or UserRepository(db)
        self._requests = requests or EmailChangeRequestRepository(db)
        self._tokens = tokens or PasswordTokenRepository(db)
        self._refresh_tokens = refresh_tokens or RefreshTokenRepository(db)

    async def verify(
        self, raw_token: str, device_refresh: str | None, now: datetime
    ) -> EmailChangeVerified:
        """Change the Email of the link's account and sign that account out everywhere.

        Args:
            raw_token: The token from the link, as posted.
            device_refresh: The refresh cookie this device sent, if any; only used to
                tell whether this device was signed in as the account.
            now: The current time; injected so tests never wait.

        Returns:
            Whether this device was signed in as the account whose Email changed.

        Side effects:
            Commits once on success: the new Email and credential version, the removed
            pending change, the invalidated password links and the revoked sessions
            (none recorded as a logout). On any failure everything is rolled back.

        Raises:
            LinkUnusableError: Unknown, expired, replaced, cancelled or used link; an
                account that may not sign in; an account whose role has the edit cell
                closed or missing (also when the matrix version row is missing); a new
                Email that is the account's own or already another account's (found by
                the lookup or the unique index).
            Exception: Any other failure of a step, including a failed read of the
                matrix, is re-raised after the rollback.
        """
        try:
            return await self._change(raw_token, device_refresh, now)
        except BaseException:
            await self._db.rollback()
            raise

    async def _change(
        self, raw_token: str, device_refresh: str | None, now: datetime
    ) -> EmailChangeVerified:
        """Run the transaction's steps and commit; the caller rolls back on any exception."""
        token_hash = hash_token(raw_token)
        row = await self._requests.get_by_token_hash(token_hash)
        if row is None:
            raise LinkUnusableError
        user_id, new_email = row.user_id, row.pending_email
        try:
            account = await self._gate.enter(user_id, AccountRequirement(state="may_sign_in"))
        except AccountGateRefused:
            raise LinkUnusableError from None
        if not await self._requests.take_if_usable(account, token_hash, now):
            raise LinkUnusableError
        user = account.user
        if not await self._authorizer.allows_system_role(
            PermissionKey.ACCOUNT_PROFILE_EDIT, user.role, self._db
        ):
            raise LinkUnusableError
        if new_email == user.email or await self._users.get_by_email(new_email) is not None:
            raise LinkUnusableError
        try:
            await self._users.change_email(account, new_email)
        except IntegrityError as exc:
            raise LinkUnusableError from exc
        await self._tokens.invalidate_open_for_user(account, now)
        await self._sessions.revoke_all(account, now)
        signed_out = await self._is_device_of(device_refresh, user_id)
        await self._db.commit()
        return EmailChangeVerified(this_device_signed_out=signed_out)

    async def _is_device_of(self, device_refresh: str | None, user_id: uuid.UUID) -> bool:
        if not device_refresh:
            return False
        found = await self._refresh_tokens.get_with_session(hash_token(device_refresh))
        return found is not None and found[1].user_id == user_id


def get_email_change_verification_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
    authorizer: Annotated[Authorizer, Depends(get_authorizer)],
) -> EmailChangeVerificationService:
    """FastAPI dependency: an ``EmailChangeVerificationService`` over the request's session.

    The ``SessionService`` comes from its own dependency over the same request session
    (FastAPI caches ``get_db`` per request), so the revocation joins this transaction.
    """
    return EmailChangeVerificationService(db, sessions=sessions, authorizer=authorizer)
