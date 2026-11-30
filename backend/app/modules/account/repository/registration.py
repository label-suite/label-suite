"""Self-registration requests (backend-agent-rules B1, B4, B5).

``use_if_usable`` is one conditional ``UPDATE`` whose row count says whether this caller
won the one-time link.
"""

import uuid
from datetime import datetime

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import AccountRegistrationRequest
from app.modules.account.repository.purge_statements import expired_registration_requests
from app.modules.account.repository.results import rowcount

__all__ = [
    "RegistrationRequestRepository",
]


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
        return rowcount(result) == 1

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
        return rowcount(result)

    async def purge_expired(self, before: datetime) -> int:
        """Delete every request, of any Email, whose link expired strictly before ``before``.

        Returns:
            How many requests were deleted.
        """
        result = await self._session.execute(
            delete(AccountRegistrationRequest)
            .where(expired_registration_requests(before))
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)
