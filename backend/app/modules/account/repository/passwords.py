"""Password links and password-reset requests (backend-agent-rules B1, B4, B5).

``PasswordTokenRepository.use_if_usable`` is one conditional ``UPDATE`` whose row count
says whether this caller won the one-time link.
"""

import uuid
from datetime import datetime

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import AccountPasswordResetRequest, AccountPasswordToken, User
from app.modules.account.repository.locked_account import LockedAccount, ensure_held
from app.modules.account.repository.purge_statements import old_password_reset_requests
from app.modules.account.repository.results import rowcount

__all__ = [
    "PasswordResetRequestRepository",
    "PasswordTokenRepository",
]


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
            .where(old_password_reset_requests(before))
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)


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

    def add(self, account: LockedAccount, row: AccountPasswordToken) -> None:
        """Stage a new one-time password link of the locked account for the next flush.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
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

    async def use_if_usable(
        self, account: LockedAccount, token_id: uuid.UUID, now: datetime
    ) -> bool:
        """Mark the locked account's link used at ``now`` if it is open and not expired.

        One conditional ``UPDATE``: of two concurrent calls only one sees a row count of 1.
        Whether the account may sign in is checked by the gate that locked it.

        Returns:
            Whether this call used it.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        result = await self._session.execute(
            update(AccountPasswordToken)
            .where(
                AccountPasswordToken.id == token_id,
                AccountPasswordToken.user_id == account.id,
                AccountPasswordToken.used_at.is_(None),
                AccountPasswordToken.invalidated_at.is_(None),
                AccountPasswordToken.expires_at > now,
            )
            .values(used_at=now)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1

    async def invalidate_open_for_user(self, account: LockedAccount, now: datetime) -> int:
        """Invalidate every open link of the locked account at ``now``.

        Returns:
            How many links were invalidated.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        result = await self._session.execute(
            update(AccountPasswordToken)
            .where(
                AccountPasswordToken.user_id == account.id,
                AccountPasswordToken.used_at.is_(None),
                AccountPasswordToken.invalidated_at.is_(None),
            )
            .values(invalidated_at=now)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)

    async def invalidate_open_for_user_by_user_id(self, user_id: uuid.UUID, now: datetime) -> int:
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
        return rowcount(result)
