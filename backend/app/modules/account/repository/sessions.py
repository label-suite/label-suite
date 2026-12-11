"""Login sessions and their refresh tokens (backend-agent-rules B1, B4, B5).

The conditional updates (``consume_if_unused``, ``reissue_if_below``) are single
``UPDATE ... WHERE`` statements whose row count says whether this caller won, so two tabs
refreshing at once behave the same on SQLite and PostgreSQL.
"""

import uuid
from datetime import datetime

from sqlalchemy import Select, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import AccountRefreshToken, AccountSession, User
from app.modules.account.repository.locked_account import (
    LockedAccount,
    ensure_held,
    ensure_owned,
)
from app.modules.account.repository.results import rowcount

__all__ = [
    "AccountSessionRepository",
    "RefreshTokenRepository",
]


class AccountSessionRepository:
    """Reads and changes ``account_session`` rows.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def add(self, account: LockedAccount, row: AccountSession) -> None:
        """Stage a new login session of the locked account for insertion at the next flush.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
            ForeignRowError: ``row`` belongs to another account.
        """
        ensure_held(account, self._session)
        ensure_owned(account, row.user_id)
        self._session.add(row)

    async def get_with_user(self, session_id: uuid.UUID) -> tuple[AccountSession, User] | None:
        """Return the login session and its account in one query, or ``None``."""
        result = await self._session.execute(
            select(AccountSession, User)
            .join(User, User.id == AccountSession.user_id)
            .where(AccountSession.id == session_id)
        )
        row = result.one_or_none()
        return None if row is None else (row[0], row[1])

    async def get(self, session_id: uuid.UUID, *, fresh: bool = False) -> AccountSession | None:
        """Return the login session, re-read from the database when ``fresh``."""
        return await self._session.get(AccountSession, session_id, populate_existing=fresh)

    async def touch(self, account: LockedAccount, session_id: uuid.UUID, at: datetime) -> None:
        """Set ``last_seen_at`` of the locked account's session to ``at``.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        await self._session.execute(
            update(AccountSession)
            .where(AccountSession.id == session_id, AccountSession.user_id == account.id)
            .values(last_seen_at=at)
            .execution_options(synchronize_session=False)
        )

    async def revoke(
        self, account: LockedAccount, session_id: uuid.UUID, at: datetime, *, logged_out: bool
    ) -> bool:
        """End one still-active session of the locked account; see ``log_out`` for a logout.

        Returns:
            Whether a still-active session was ended.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        return await self._end(session_id, at, logged_out=logged_out, owner_id=account.id)

    async def log_out(self, session_id: uuid.UUID, at: datetime) -> bool:
        """End one still-active session as an explicit logout, without the account lock.

        Signing out of this device only ends its own session, so it does not enter the
        account write gate (system-design §25 條路徑的遷移 #5).

        Returns:
            Whether a still-active session was ended.
        """
        return await self._end(session_id, at, logged_out=True)

    async def end_without_logout(self, session_id: uuid.UUID, at: datetime) -> bool:
        """End one still-active session without recording a logout or locking its account.

        Used when a registration replaces the account signed in on this device.

        Returns:
            Whether a still-active session was ended.
        """
        return await self._end(session_id, at, logged_out=False)

    async def _end(
        self,
        session_id: uuid.UUID,
        at: datetime,
        *,
        logged_out: bool,
        owner_id: uuid.UUID | None = None,
    ) -> bool:
        """End one session that is still active.

        Args:
            session_id: The session to end.
            at: The time to record.
            logged_out: Whether this is an explicit, verifiable logout; only then is
                ``logged_out_at`` written as well.
            owner_id: When given, the session must belong to this account.

        Returns:
            Whether a still-active session was ended.
        """
        values: dict[str, datetime] = {"revoked_at": at}
        if logged_out:
            values["logged_out_at"] = at
        owned = [] if owner_id is None else [AccountSession.user_id == owner_id]
        result = await self._session.execute(
            update(AccountSession)
            .where(AccountSession.id == session_id, AccountSession.revoked_at.is_(None), *owned)
            .values(**values)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1

    async def revoke_all_for_user(self, account: LockedAccount, at: datetime) -> int:
        """End every active session of the locked account, without recording a logout.

        Returns:
            How many sessions were ended.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        result = await self._session.execute(
            update(AccountSession)
            .where(AccountSession.user_id == account.id, AccountSession.revoked_at.is_(None))
            .values(revoked_at=at)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)

    async def clear_source_info_for_user(self, account: LockedAccount) -> int:
        """Clear the sign-in source of every session of the locked account; keep the rows.

        Returns:
            How many sessions still held a source and were cleared.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        result = await self._session.execute(
            update(AccountSession)
            .where(AccountSession.user_id == account.id, AccountSession.source_info.is_not(None))
            .values(source_info=None)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)

    async def revoke_all_except(
        self, account: LockedAccount, keep_session_id: uuid.UUID, at: datetime
    ) -> int:
        """End every active session of the locked account but ``keep_session_id``.

        Returns:
            How many sessions were ended.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        result = await self._session.execute(
            update(AccountSession)
            .where(
                AccountSession.user_id == account.id,
                AccountSession.id != keep_session_id,
                AccountSession.revoked_at.is_(None),
            )
            .values(revoked_at=at)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)


def _sessions_of(account: LockedAccount) -> Select[uuid.UUID]:
    """Return the ids of the locked account's sessions, the owners of its refresh tokens."""
    return select(AccountSession.id).where(AccountSession.user_id == account.id)


class RefreshTokenRepository:
    """Reads and changes ``account_refresh_token`` rows.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, account: LockedAccount, row: AccountRefreshToken) -> None:
        """Stage a new refresh token of the locked account's session for the next flush.

        Reads the owner of ``row``'s session first, so a token is never added to a
        session of another account.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
            ForeignRowError: ``row``'s session belongs to another account or does not
                exist.
        """
        ensure_held(account, self._session)
        owner = await self._session.scalar(
            select(AccountSession.user_id).where(AccountSession.id == row.session_id)
        )
        ensure_owned(account, owner)
        self._session.add(row)

    async def get_with_session(
        self, token_hash: str
    ) -> tuple[AccountRefreshToken, AccountSession, User] | None:
        """Return the token with this hash, its session and its account, or ``None``."""
        result = await self._session.execute(
            select(AccountRefreshToken, AccountSession, User)
            .join(AccountSession, AccountSession.id == AccountRefreshToken.session_id)
            .join(User, User.id == AccountSession.user_id)
            .where(AccountRefreshToken.token_hash == token_hash)
        )
        row = result.one_or_none()
        return None if row is None else (row[0], row[1], row[2])

    async def consume_if_unused(
        self, account: LockedAccount, token_id: uuid.UUID, at: datetime
    ) -> bool:
        """Mark the locked account's token consumed at ``at`` unless someone already did.

        Returns:
            Whether this call consumed it.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        result = await self._session.execute(
            update(AccountRefreshToken)
            .where(
                AccountRefreshToken.id == token_id,
                AccountRefreshToken.consumed_at.is_(None),
                AccountRefreshToken.session_id.in_(_sessions_of(account)),
            )
            .values(consumed_at=at)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1

    async def consumed_at(self, token_id: uuid.UUID) -> datetime | None:
        """Return the token's current ``consumed_at``, read fresh from the database."""
        result = await self._session.execute(
            select(AccountRefreshToken.consumed_at).where(AccountRefreshToken.id == token_id)
        )
        return result.scalar_one_or_none()

    async def reissue_if_below(
        self, account: LockedAccount, token_id: uuid.UUID, limit: int
    ) -> bool:
        """Count one more grace-period reissue of the locked account's token, below ``limit``.

        Returns:
            Whether this call may reissue.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        result = await self._session.execute(
            update(AccountRefreshToken)
            .where(
                AccountRefreshToken.id == token_id,
                AccountRefreshToken.reissue_count < limit,
                AccountRefreshToken.session_id.in_(_sessions_of(account)),
            )
            .values(reissue_count=AccountRefreshToken.reissue_count + 1)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1
