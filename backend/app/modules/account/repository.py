"""Data access of the account module (backend-agent-rules B1, B4, B5).

Repositories only read and write through SQLAlchemy and never commit: the service that
owns the transaction does. The conditional updates (``consume_if_unused``,
``reissue_if_below``) are single ``UPDATE ... WHERE`` statements whose row count says
whether this caller won, so two tabs refreshing at once behave the same on SQLite and
PostgreSQL (system-design §元件清單). ``RegistrationRequestRepository.use_if_usable`` and
``PasswordTokenRepository.use_if_usable`` work the same way for one-time links.
"""

import uuid
from datetime import datetime
from typing import Any, cast

from sqlalchemy import CursorResult, delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import (
    AccountPasswordResetRequest,
    AccountPasswordToken,
    AccountRefreshToken,
    AccountRegistrationRequest,
    AccountSession,
    User,
)

__all__ = [
    "AccountSessionRepository",
    "PasswordResetRequestRepository",
    "PasswordTokenRepository",
    "RefreshTokenRepository",
    "RegistrationRequestRepository",
    "UserRepository",
]


def _rowcount(result: object) -> int:
    """Return the affected-row count of an ``UPDATE`` result (always a ``CursorResult``)."""
    return int(cast("CursorResult[Any]", result).rowcount)


class UserRepository:
    """Reads and adds ``users`` rows.

    Args:
        session: The async session of the current request or command.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        """Return the account with this ID, or ``None``."""
        return await self._session.get(User, user_id)

    async def get_by_email(self, normalized: str) -> User | None:
        """Return the account whose stored (already normalised) Email equals ``normalized``."""
        result = await self._session.execute(select(User).where(User.email == normalized))
        return result.scalar_one_or_none()

    async def get_by_google_subject(self, subject: str) -> User | None:
        """Return the account linked to this Google ``sub``, or ``None``."""
        result = await self._session.execute(select(User).where(User.google_subject == subject))
        return result.scalar_one_or_none()

    async def get_seeder(self) -> User | None:
        """Return the Seeder admin, or ``None`` when there is none yet."""
        result = await self._session.execute(select(User).where(User.is_seeder.is_(True)))
        return result.scalar_one_or_none()

    async def count(self) -> int:
        """Return how many accounts exist."""
        result = await self._session.execute(select(func.count()).select_from(User))
        return int(result.scalar_one())

    def add(self, user: User) -> None:
        """Stage a new account for insertion at the next flush."""
        self._session.add(user)


class AccountSessionRepository:
    """Reads and changes ``account_session`` rows.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def add(self, row: AccountSession) -> None:
        """Stage a new login session for insertion at the next flush."""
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

    async def touch(self, session_id: uuid.UUID, at: datetime) -> None:
        """Set ``last_seen_at`` of the session to ``at``."""
        await self._session.execute(
            update(AccountSession)
            .where(AccountSession.id == session_id)
            .values(last_seen_at=at)
            .execution_options(synchronize_session=False)
        )

    async def revoke(self, session_id: uuid.UUID, at: datetime, *, logged_out: bool) -> bool:
        """End one session that is still active.

        Args:
            session_id: The session to end.
            at: The time to record.
            logged_out: Whether this is an explicit, verifiable logout; only then is
                ``logged_out_at`` written as well.

        Returns:
            Whether a still-active session was ended.
        """
        values: dict[str, datetime] = {"revoked_at": at}
        if logged_out:
            values["logged_out_at"] = at
        result = await self._session.execute(
            update(AccountSession)
            .where(AccountSession.id == session_id, AccountSession.revoked_at.is_(None))
            .values(**values)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result) == 1

    async def revoke_all_for_user(self, user_id: uuid.UUID, at: datetime) -> int:
        """End every active session of the account, without recording a logout.

        Returns:
            How many sessions were ended.
        """
        result = await self._session.execute(
            update(AccountSession)
            .where(AccountSession.user_id == user_id, AccountSession.revoked_at.is_(None))
            .values(revoked_at=at)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result)


class RefreshTokenRepository:
    """Reads and changes ``account_refresh_token`` rows.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def add(self, row: AccountRefreshToken) -> None:
        """Stage a new refresh token for insertion at the next flush."""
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

    async def consume_if_unused(self, token_id: uuid.UUID, at: datetime) -> bool:
        """Mark the token consumed at ``at`` unless someone already did.

        Returns:
            Whether this call consumed it.
        """
        result = await self._session.execute(
            update(AccountRefreshToken)
            .where(AccountRefreshToken.id == token_id, AccountRefreshToken.consumed_at.is_(None))
            .values(consumed_at=at)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result) == 1

    async def consumed_at(self, token_id: uuid.UUID) -> datetime | None:
        """Return the token's current ``consumed_at``, read fresh from the database."""
        result = await self._session.execute(
            select(AccountRefreshToken.consumed_at).where(AccountRefreshToken.id == token_id)
        )
        return result.scalar_one_or_none()

    async def reissue_if_below(self, token_id: uuid.UUID, limit: int) -> bool:
        """Count one more grace-period reissue unless the token already had ``limit``.

        Returns:
            Whether this call may reissue.
        """
        result = await self._session.execute(
            update(AccountRefreshToken)
            .where(AccountRefreshToken.id == token_id, AccountRefreshToken.reissue_count < limit)
            .values(reissue_count=AccountRefreshToken.reissue_count + 1)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result) == 1


class RegistrationRequestRepository:
    """Reads and changes ``account_registration_request`` rows; never commits.

    "Open" means neither used nor invalidated, whatever ``expires_at`` says: an expired
    open row still holds the partial unique index on ``email``.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def add(self, row: AccountRegistrationRequest) -> None:
        """Stage a new registration request for insertion at the next flush."""
        self._session.add(row)

    async def get_by_token_hash(self, token_hash: str) -> AccountRegistrationRequest | None:
        """Return the request whose link token hashes to ``token_hash``, or ``None``."""
        result = await self._session.execute(
            select(AccountRegistrationRequest).where(
                AccountRegistrationRequest.token_hash == token_hash
            )
        )
        return result.scalar_one_or_none()

    async def count_since(self, normalized_email: str, since: datetime) -> int:
        """Return how many requests for this Email were created strictly after ``since``.

        Used, invalidated and expired rows count too; a withdrawn submission was deleted
        and so does not.
        """
        result = await self._session.execute(
            select(func.count())
            .select_from(AccountRegistrationRequest)
            .where(
                AccountRegistrationRequest.email == normalized_email,
                AccountRegistrationRequest.created_at > since,
            )
        )
        return int(result.scalar_one())

    async def use_if_usable(self, request_id: uuid.UUID, now: datetime) -> bool:
        """Mark the request used at ``now`` if it is open and not yet expired.

        One conditional ``UPDATE``: of two concurrent calls only one sees a row count of 1.

        Returns:
            Whether this call used it.
        """
        result = await self._session.execute(
            update(AccountRegistrationRequest)
            .where(
                AccountRegistrationRequest.id == request_id,
                AccountRegistrationRequest.used_at.is_(None),
                AccountRegistrationRequest.invalidated_at.is_(None),
                AccountRegistrationRequest.expires_at > now,
            )
            .values(used_at=now)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result) == 1

    async def delete(self, request_id: uuid.UUID) -> None:
        """Delete the request with this ID; nothing happens when there is none."""
        await self._session.execute(
            delete(AccountRegistrationRequest)
            .where(AccountRegistrationRequest.id == request_id)
            .execution_options(synchronize_session=False)
        )

    async def invalidate_open_for_email(self, normalized_email: str, now: datetime) -> int:
        """Invalidate every open request for this Email at ``now``, expired or not.

        Returns:
            How many requests were invalidated.
        """
        result = await self._session.execute(
            update(AccountRegistrationRequest)
            .where(
                AccountRegistrationRequest.email == normalized_email,
                AccountRegistrationRequest.used_at.is_(None),
                AccountRegistrationRequest.invalidated_at.is_(None),
            )
            .values(invalidated_at=now)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result)

    async def purge_expired(self, before: datetime) -> int:
        """Delete every request, of any Email, whose link expired strictly before ``before``.

        Returns:
            How many requests were deleted.
        """
        result = await self._session.execute(
            delete(AccountRegistrationRequest)
            .where(AccountRegistrationRequest.expires_at < before)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result)


class PasswordTokenRepository:
    """Reads and changes ``account_password_token`` rows; never commits.

    "Open" means neither used nor invalidated, whatever ``expires_at`` says: an expired
    open row still holds the partial unique index on ``user_id``. Rows are looked up by
    the hash of the link value only; the raw value never reaches this class.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def add(self, row: AccountPasswordToken) -> None:
        """Stage a new password link for insertion at the next flush."""
        self._session.add(row)

    async def get_with_user(self, token_hash: str) -> tuple[AccountPasswordToken, User] | None:
        """Return the link whose value hashes to ``token_hash`` and its account, or ``None``."""
        result = await self._session.execute(
            select(AccountPasswordToken, User)
            .join(User, User.id == AccountPasswordToken.user_id)
            .where(AccountPasswordToken.token_hash == token_hash)
        )
        row = result.one_or_none()
        return None if row is None else (row[0], row[1])

    async def use_if_usable(self, token_id: uuid.UUID, now: datetime) -> bool:
        """Mark the link used at ``now`` if it is open and not yet expired.

        One conditional ``UPDATE``: of two concurrent calls only one sees a row count of 1.
        Whether the account may sign in is not checked here.

        Returns:
            Whether this call used it.
        """
        result = await self._session.execute(
            update(AccountPasswordToken)
            .where(
                AccountPasswordToken.id == token_id,
                AccountPasswordToken.used_at.is_(None),
                AccountPasswordToken.invalidated_at.is_(None),
                AccountPasswordToken.expires_at > now,
            )
            .values(used_at=now)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result) == 1

    async def invalidate_open_for_user(self, user_id: uuid.UUID, now: datetime) -> int:
        """Invalidate every open link of the account at ``now``, of any purpose, expired or not.

        Returns:
            How many links were invalidated.
        """
        result = await self._session.execute(
            update(AccountPasswordToken)
            .where(
                AccountPasswordToken.user_id == user_id,
                AccountPasswordToken.used_at.is_(None),
                AccountPasswordToken.invalidated_at.is_(None),
            )
            .values(invalidated_at=now)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result)


class PasswordResetRequestRepository:
    """Counts, adds and purges ``account_password_reset_request`` rows; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def add(self, row: AccountPasswordResetRequest) -> None:
        """Stage a new reset request for insertion at the next flush."""
        self._session.add(row)

    async def count_since(self, normalized_email: str, since: datetime) -> int:
        """Return how many requests for this Email were created strictly after ``since``."""
        result = await self._session.execute(
            select(func.count())
            .select_from(AccountPasswordResetRequest)
            .where(
                AccountPasswordResetRequest.email == normalized_email,
                AccountPasswordResetRequest.created_at > since,
            )
        )
        return int(result.scalar_one())

    async def purge_before(self, before: datetime) -> int:
        """Delete every request, of any Email, created at or before ``before``.

        Returns:
            How many requests were deleted.
        """
        result = await self._session.execute(
            delete(AccountPasswordResetRequest)
            .where(AccountPasswordResetRequest.created_at <= before)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result)
