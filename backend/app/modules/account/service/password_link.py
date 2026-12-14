"""Checking and using a one-time password link (spec ``password-reset``).

Steps and transaction follow system-design §用連結設定密碼：步驟與交易. Reset links and
invitee links share one table, one check and one redemption; nothing here branches on
the purpose, which is only handed back for the page to pick its texts.
``PasswordLinkService.check`` only reads and never commits, so a link can be checked any
number of times. ``PasswordLinkService.redeem`` hashes the new password before any write
(clarification D17), then in one transaction uses the link with a conditional update,
checks the account may still sign in, writes the new hash with ``credential_version + 1``,
invalidates the account's other open links of any purpose, cancels its pending Email
change and revokes every session without recording a logout (clarification D16); any
failure rolls the whole transaction back. Every refusal is the same
``LinkUnusableError``, so no answer says why.
"""

from datetime import datetime
from typing import Annotated, final

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.passwords import PasswordHasher
from app.core.tokens import hash_token
from app.modules.account.models import AccountPasswordToken, User
from app.modules.account.repository import (
    EmailChangeRequestRepository,
    PasswordTokenRepository,
    UserRepository,
)
from app.modules.account.schemas import (
    PASSWORD_LINK_PURPOSES,
    PasswordLinkCheckData,
    PasswordLinkPurpose,
    PasswordLinkRedemptionData,
)
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    may_sign_in,
    sealed_service,
)
from app.modules.account.service.errors import LinkUnusableError
from app.modules.account.service.session import (
    SessionRevocation,
    SessionService,
    get_session_service,
)

__all__ = ["PasswordLinkService", "get_password_link_service"]


def _purpose(stored: str) -> PasswordLinkPurpose:
    """Return ``stored`` as a purpose; the table's CHECK keeps any other value out."""
    for purpose in PASSWORD_LINK_PURPOSES:
        if stored == purpose:
            return purpose
    raise LinkUnusableError


def _usable(link: AccountPasswordToken, user: User, now: datetime) -> bool:
    return (
        link.used_at is None
        and link.invalidated_at is None
        and now < link.expires_at
        and may_sign_in(user)
    )


@final
@sealed_service
class PasswordLinkService:
    """Checks one-time password links and sets a password with one; owns that transaction.

    Args:
        db: The request's session; committed or rolled back here, never by the
            repositories.
        sessions: Revokes every session of the account; it stages the update and leaves
            the commit to this service.
        hasher: Hashes the new password; a default ``PasswordHasher`` when omitted.
        tokens: Reads, uses and invalidates links; built over ``db`` when omitted.
        users: Sets the new password; built over ``db`` when omitted.
        email_changes: Cancels the pending Email change; built over ``db`` when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        sessions: SessionRevocation,
        hasher: PasswordHasher | None = None,
        tokens: PasswordTokenRepository | None = None,
        users: UserRepository | None = None,
        email_changes: EmailChangeRequestRepository | None = None,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._sessions = sessions
        self._hasher = hasher or PasswordHasher()
        self._tokens = tokens or PasswordTokenRepository(db)
        self._users = users or UserRepository(db)
        self._email_changes = email_changes or EmailChangeRequestRepository(db)

    async def check(self, raw_token: str, now: datetime) -> PasswordLinkCheckData:
        """Say whether a link can be used, without using it.

        Usable means the value is known, the link is neither used nor invalidated, ``now``
        is before its ``expires_at``, and its account is active and not anonymised.

        Args:
            raw_token: The value from the link, as posted.
            now: The current time; injected so tests never wait.

        Returns:
            The link's purpose.

        Side effects:
            One read; nothing is written or committed.

        Raises:
            LinkUnusableError: For every reason the link cannot be used.
        """
        found = await self._tokens.get_with_user(hash_token(raw_token))
        if found is None or not _usable(found[0], found[1], now):
            raise LinkUnusableError
        return PasswordLinkCheckData(purpose=_purpose(found[0].purpose))

    async def redeem(
        self, raw_token: str, password: str, now: datetime
    ) -> PasswordLinkRedemptionData:
        """Set the account's password with a link, and sign the account out everywhere.

        The new password is hashed first, before any write and also when the link turns
        out to be unusable. Then one transaction: read the link without writing, enter the
        account write gate (the account must still sign in), use the link with a
        conditional update, write the hash and add one to the ``credential_version`` read
        inside the lock, invalidate the account's other open links of any purpose,
        cancel its pending Email change, revoke every session without recording a logout,
        and commit. Whether mail is
        configured is not read, so a link mailed earlier still works. A repeat of a
        committed call finds the link used and is refused; nothing is replayed.

        Args:
            raw_token: The value from the link, as posted.
            password: The new password, already validated by the request schema.
            now: The current time; injected so tests never wait.

        Returns:
            The used link's purpose.

        Side effects:
            Commits once on success. On any failure the transaction is rolled back, so the
            password, the links, the pending Email change and the sessions are unchanged.

        Raises:
            LinkUnusableError: Unknown, expired, used or invalidated link, a concurrent
                redemption that used it first, or an account that may not sign in.
            Exception: Any other failure of a step is re-raised after the rollback.
        """
        hashed = await self._hasher.hash(password)
        try:
            purpose = await self._use_and_set(raw_token, hashed, now)
        except BaseException:
            await self._db.rollback()
            raise
        return PasswordLinkRedemptionData(purpose=purpose)

    async def _use_and_set(self, raw_token: str, hashed: str, now: datetime) -> PasswordLinkPurpose:
        """Run the transaction's steps and commit; the caller rolls back on any exception."""
        found = await self._tokens.get_with_user(hash_token(raw_token))
        if found is None:
            raise LinkUnusableError
        link, user = found
        purpose = _purpose(link.purpose)
        try:
            account = await self._gate.enter(user.id, AccountRequirement(state="may_sign_in"))
        except AccountGateRefused:
            raise LinkUnusableError from None
        if not await self._tokens.use_if_usable(account, link.id, now):
            raise LinkUnusableError
        await self._users.set_password(account, hashed, bump=True)
        await self._tokens.invalidate_open_for_user(account, now)
        await self._email_changes.delete_for_user(account)
        await self._sessions.revoke_all(account, now)
        await self._db.commit()
        return purpose


def get_password_link_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
) -> PasswordLinkService:
    """FastAPI dependency: a ``PasswordLinkService`` over the request's session.

    The ``SessionService`` comes from its own dependency, over the same request session
    (FastAPI caches ``get_db`` per request), so the revocation joins this transaction.
    """
    return PasswordLinkService(db, sessions=sessions)
