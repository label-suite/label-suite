"""Reads and replaces ``account_notification_preference`` rows (backend-agent-rules B1, B5)."""

import uuid
from collections.abc import Sequence

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import AccountNotificationPreference

__all__ = ["NotificationPreferenceRepository"]


class NotificationPreferenceRepository:
    """Reads and replaces one account's notification switches; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_for_user(self, user_id: uuid.UUID) -> list[AccountNotificationPreference]:
        """Return every stored row of the account, in no particular order."""
        result = await self._session.execute(
            select(AccountNotificationPreference).where(
                AccountNotificationPreference.user_id == user_id
            )
        )
        return list(result.scalars())

    async def replace_for_user(
        self, user_id: uuid.UUID, rows: Sequence[AccountNotificationPreference]
    ) -> None:
        """Delete the account's rows, then stage and flush ``rows`` in their place.

        Raises:
            sqlalchemy.exc.IntegrityError: Another transaction inserted one of the same
                primary keys first (PostgreSQL only; SQLite holds one write lock).
        """
        await self._session.execute(
            delete(AccountNotificationPreference).where(
                AccountNotificationPreference.user_id == user_id
            )
        )
        self._session.add_all(rows)
        await self._session.flush()
