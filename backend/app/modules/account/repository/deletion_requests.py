"""Records which accounts were deleted (``user_deletion_request``; B1, B5).

One row per deleted account, written in the transaction that anonymises it, so a
restore from a backup taken before the deletion knows to delete the account again.
Rows are only ever added.
"""

import uuid
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import UserDeletionRequest
from app.modules.account.repository.locked_account import LockedAccount, ensure_held

__all__ = ["UserDeletionRequestRepository"]


class UserDeletionRequestRepository:
    """Adds deletion records; never reads, changes or commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, account: LockedAccount, requested_at: datetime) -> None:
        """Stage the record of the locked, deleted account and flush it.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        self._session.add(UserDeletionRequest(user_id=account.id, requested_at=requested_at))
        await self._session.flush()

    async def add_by_user_id(self, user_id: uuid.UUID, requested_at: datetime) -> None:
        """Stage the record of one deleted account and flush it.

        Args:
            user_id: The deleted account.
            requested_at: When it was deleted, timezone-aware.

        Raises:
            IntegrityError: The account already has a record (it was deleted before).
        """
        self._session.add(UserDeletionRequest(user_id=user_id, requested_at=requested_at))
        await self._session.flush()
