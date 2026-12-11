"""Reads and replaces ``account_notification_preference`` rows (backend-agent-rules B1, B5)."""

import uuid
from collections.abc import Sequence

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import AccountNotificationPreference
from app.modules.account.repository.locked_account import (
    LockedAccount,
    ensure_held,
    ensure_owned,
)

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
        self, account: LockedAccount, rows: Sequence[AccountNotificationPreference]
    ) -> None:
        """Delete the locked account's rows, then stage and flush ``rows`` in their place.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
            ForeignRowError: A row names another account.
            sqlalchemy.exc.IntegrityError: Another transaction inserted one of the same
                primary keys first (PostgreSQL only; SQLite holds one write lock).
        """
        ensure_held(account, self._session)
        for row in rows:
            ensure_owned(account, row.user_id)
        await self._session.execute(
            delete(AccountNotificationPreference).where(
                AccountNotificationPreference.user_id == account.id
            )
        )
        self._session.add_all(rows)
        await self._session.flush()
