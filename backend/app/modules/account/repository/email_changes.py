"""Pending Email changes (email-change system-design D1, D2, D4, D5, D9; B1, B4, B5).

``account_email_change_request`` holds at most one row per account, keyed by
``user_id``. Submitting replaces the row; a resend rotates its token and times with one
conditional ``UPDATE``; using the link removes it with one conditional ``DELETE``;
cancelling removes it. The row counts of the conditional statements say which of two
concurrent callers won. Nothing here commits: the service that owns the transaction does.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import delete, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import AccountEmailChangeRequest
from app.modules.account.repository.locked_account import LockedAccount, ensure_held
from app.modules.account.repository.results import rowcount

__all__ = ["EmailChangeRequestRepository", "EmailChangeSnapshot"]


@dataclass(frozen=True)
class EmailChangeSnapshot:
    """The four columns of a pending change, as read before it was replaced or rotated.

    Kept by the service so a mail that cannot be queued can put the row back.

    Attributes:
        pending_email: The pending new Email, normalised.
        token_hash: The SHA-256 hex of the link token.
        expires_at: When the link expires.
        last_sent_at: When its mail was sent.
    """

    pending_email: str
    token_hash: str
    expires_at: datetime
    last_sent_at: datetime

    @classmethod
    def of(cls, row: AccountEmailChangeRequest) -> "EmailChangeSnapshot":
        """Return the snapshot of ``row``'s current values."""
        return cls(
            pending_email=row.pending_email,
            token_hash=row.token_hash,
            expires_at=row.expires_at,
            last_sent_at=row.last_sent_at,
        )


class EmailChangeRequestRepository:
    """Reads and changes ``account_email_change_request`` rows; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_for_user(self, user_id: uuid.UUID) -> AccountEmailChangeRequest | None:
        """Return the account's pending change as stored now, expired or not, or ``None``."""
        result = await self._session.execute(
            select(AccountEmailChangeRequest)
            .where(AccountEmailChangeRequest.user_id == user_id)
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def get_by_token_hash(self, token_hash: str) -> AccountEmailChangeRequest | None:
        """Return the pending change whose link token hashes to ``token_hash``, or ``None``."""
        result = await self._session.execute(
            select(AccountEmailChangeRequest).where(
                AccountEmailChangeRequest.token_hash == token_hash
            )
        )
        return result.scalar_one_or_none()

    async def replace(self, account: LockedAccount, row: AccountEmailChangeRequest) -> None:
        """Replace the locked account's pending change with ``row``'s values.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        await self.replace_by_user_id(row)

    async def replace_by_user_id(self, row: AccountEmailChangeRequest) -> None:
        """Delete the account's current row, if any, and insert ``row``'s values instead.

        Both are statements rather than unit-of-work changes, so a previously loaded row
        of the same account in the session does not clash with the new one, and a
        concurrent insert for the same account fails here rather than at commit.
        ``row`` itself is not added to the session.

        Raises:
            IntegrityError: Another transaction inserted a row for the account first
                (PostgreSQL); the caller rolls back.
        """
        await self.delete_for_user_by_user_id(row.user_id)
        await self._session.execute(
            insert(AccountEmailChangeRequest).values(
                user_id=row.user_id,
                pending_email=row.pending_email,
                token_hash=row.token_hash,
                expires_at=row.expires_at,
                last_sent_at=row.last_sent_at,
            )
        )

    async def rotate_if_cooled(
        self,
        user_id: uuid.UUID,
        read_hash: str,
        new_hash: str,
        expires_at: datetime,
        sent_at: datetime,
        sent_before: datetime,
    ) -> bool:
        """Give the row a new token and times if it is still the one read and cooled down.

        One conditional ``UPDATE``: it matches only while the token is ``read_hash``, the
        link has not expired at ``sent_at`` and the last mail went out at or before
        ``sent_before``. Of two concurrent resends only one sees a row count of 1.

        Args:
            user_id: The account.
            read_hash: The token hash the caller read.
            new_hash: The hash of the new token.
            expires_at: The new link's expiry.
            sent_at: The time of this resend, stored as ``last_sent_at``.
            sent_before: The latest ``last_sent_at`` that is cooled down.

        Returns:
            Whether the row was rotated.
        """
        result = await self._session.execute(
            update(AccountEmailChangeRequest)
            .where(
                AccountEmailChangeRequest.user_id == user_id,
                AccountEmailChangeRequest.token_hash == read_hash,
                AccountEmailChangeRequest.expires_at > sent_at,
                AccountEmailChangeRequest.last_sent_at <= sent_before,
            )
            .values(token_hash=new_hash, expires_at=expires_at, last_sent_at=sent_at)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1

    async def restore(
        self, user_id: uuid.UUID, current_hash: str, previous: EmailChangeSnapshot | None
    ) -> None:
        """Put the row back as it was before this call's write, if it is still that write.

        Only a row whose token is ``current_hash`` is touched, so a change written since
        by another request is left alone. With no ``previous`` the row is deleted;
        otherwise its four columns are written back.
        """
        condition = (
            AccountEmailChangeRequest.user_id == user_id,
            AccountEmailChangeRequest.token_hash == current_hash,
        )
        if previous is None:
            await self._session.execute(
                delete(AccountEmailChangeRequest)
                .where(*condition)
                .execution_options(synchronize_session=False)
            )
            return
        await self._session.execute(
            update(AccountEmailChangeRequest)
            .where(*condition)
            .values(
                pending_email=previous.pending_email,
                token_hash=previous.token_hash,
                expires_at=previous.expires_at,
                last_sent_at=previous.last_sent_at,
            )
            .execution_options(synchronize_session=False)
        )

    async def take_if_usable(self, user_id: uuid.UUID, token_hash: str, now: datetime) -> bool:
        """Delete the row if its token is ``token_hash`` and it has not expired at ``now``.

        One conditional ``DELETE``: of two concurrent clicks on one link only one sees a
        row count of 1.

        Returns:
            Whether this call took it.
        """
        result = await self._session.execute(
            delete(AccountEmailChangeRequest)
            .where(
                AccountEmailChangeRequest.user_id == user_id,
                AccountEmailChangeRequest.token_hash == token_hash,
                AccountEmailChangeRequest.expires_at > now,
            )
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1

    async def delete_for_user(self, account: LockedAccount) -> int:
        """Delete the locked account's pending change, if any; cancelling it.

        Returns:
            How many rows were deleted.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        return await self.delete_for_user_by_user_id(account.id)

    async def delete_for_user_by_user_id(self, user_id: uuid.UUID) -> int:
        """Delete the account's pending change, if any; cancelling it.

        Returns:
            How many rows were deleted (0 or 1).
        """
        result = await self._session.execute(
            delete(AccountEmailChangeRequest)
            .where(AccountEmailChangeRequest.user_id == user_id)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)
