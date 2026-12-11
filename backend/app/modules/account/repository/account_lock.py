"""The only code that locks an account's ``users`` row (issue #1017, design D3).

A lock is ``UPDATE users SET updated_at = updated_at WHERE id = :id``: no value changes,
and the row stays locked until the transaction ends, as a row lock on PostgreSQL and as
the database write lock on SQLite. The row is then re-read with ``populate_existing``,
so the ``User`` handed back carries every value committed before the lock. The locks
never build a ``LockedAccount``: only the gate mints one, after its checks (ruling 12).

Only ``service/account_gate.py`` imports this module; ``repository/__init__.py`` does
not export it, so every other caller locks through the account write gate.
"""

import uuid

from sqlalchemy import ColumnElement, Select, Update, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.modules.account.models import User
from app.modules.account.repository.managed_users import active_admin_conditions
from app.modules.account.repository.results import rowcount

__all__ = ["AccountRowLock", "SyncAccountRowLock"]


def _lock_rows(*conditions: ColumnElement[bool]) -> Update:
    """Return the ``UPDATE`` that locks the ``users`` rows matching ``conditions``."""
    return (
        update(User)
        .where(*conditions)
        .values(updated_at=User.updated_at)
        .execution_options(synchronize_session=False)
    )


def _reread(user_id: uuid.UUID) -> Select[User]:
    """Return the ``SELECT`` that re-reads the account over any copy already loaded."""
    return select(User).where(User.id == user_id).execution_options(populate_existing=True)


class AccountRowLock:
    """Lock an account's row through an API request's async session.

    Args:
        session: The async session whose transaction the calling service owns.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    @property
    def session(self) -> AsyncSession:
        """The session this lock was built on; the gate checks it is its own."""
        return self._session

    async def acquire(self, user_id: uuid.UUID) -> User | None:
        """Lock the account's row and re-read it inside the lock.

        Args:
            user_id: The account to lock.

        Returns:
            The re-read account, or ``None`` when no such row exists (nothing is locked).
        """
        locked = await self._session.execute(_lock_rows(User.id == user_id))
        if rowcount(locked) != 1:
            return None
        user = (await self._session.execute(_reread(user_id))).scalar_one()
        return user

    async def acquire_with_active_admins(self, user_id: uuid.UUID) -> User | None:
        """Lock every active, not deleted system administrator, then the account.

        Demoting or deactivating takes the administrators first and the target second,
        so two such requests always lock in the same order (system-design §鎖的順序).

        Args:
            user_id: The account to lock after the administrators.

        Returns:
            The re-read account, or ``None`` when no such row exists.
        """
        await self._session.execute(_lock_rows(*active_admin_conditions()))
        return await self.acquire(user_id)


class SyncAccountRowLock:
    """Lock an account's row through a worker's sync session.

    Args:
        session: The sync session whose transaction the calling job owns.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    @property
    def session(self) -> Session:
        """The session this lock was built on; the gate checks it is its own."""
        return self._session

    def acquire(self, user_id: uuid.UUID) -> User | None:
        """Lock the account's row and re-read it inside the lock.

        Args:
            user_id: The account to lock.

        Returns:
            The re-read account, or ``None`` when no such row exists (nothing is locked).
        """
        locked = self._session.execute(_lock_rows(User.id == user_id))
        if rowcount(locked) != 1:
            return None
        user = self._session.execute(_reread(user_id)).scalar_one()
        return user
