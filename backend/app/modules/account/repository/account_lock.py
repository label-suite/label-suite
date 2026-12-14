"""The only code that locks an account's ``users`` row (issue #1017, design D3).

A lock is ``UPDATE users SET updated_at = updated_at WHERE id = :id``: no value changes,
and the row stays locked until the transaction ends, as a row lock on PostgreSQL and as
the database write lock on SQLite. The row is then re-read with ``populate_existing``,
so the ``User`` handed back carries every value committed before the lock. The locks
never build a ``LockedAccount``: only the gate mints one, after its checks (ruling 12).

A test may pass ``pause`` to wait or observe at three fixed points (``LockPoint``); the
locks still send their own statements and re-read after the last point, so a pause can
delay the lock but never replace it. A pause that ends the transaction holding the lock
is refused with ``RuntimeError("account_lock_released_during_pause")``.

Neither lock can be subclassed, ``__slots__`` keeps a method from being replaced on an
instance, and a lock only accepts the session core hands out, as ``app.core.db``'s
``is_core_session`` decides (exactly ``AsyncSession`` for a request, exactly ``Session`` for
a worker): a proxy around a real session could otherwise answer the lock's ``UPDATE`` itself
while the writes reach the database (``account_lock_untrusted_session``).

Only ``service/account_gate.py`` imports this module; ``repository/__init__.py`` does
not export it, so every other caller locks through the account write gate.
"""

import uuid
from collections.abc import Awaitable, Callable
from typing import Literal

from sqlalchemy import ColumnElement, Select, Update, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session, SessionTransaction

from app.core.db import is_core_session
from app.modules.account.models import User
from app.modules.account.repository.locked_account import innermost_transaction, still_open
from app.modules.account.repository.managed_users import active_admin_conditions
from app.modules.account.repository.results import rowcount

__all__ = [
    "AccountRowLock",
    "AsyncLockPause",
    "LockPoint",
    "SyncAccountRowLock",
    "SyncLockPause",
]

LockPoint = Literal["before_admins", "before_target", "target_locked"]
"""Where a lock pauses: before the administrator-set lock, before the target's lock, and
after the target's lock but before the re-read."""

AsyncLockPause = Callable[[LockPoint, uuid.UUID], Awaitable[None]]
"""A test hook the async lock awaits at each ``LockPoint``; its result is ignored."""

SyncLockPause = Callable[[LockPoint, uuid.UUID], None]
"""A test hook the sync lock calls at each ``LockPoint``; its result is ignored."""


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


def _holding(session: AsyncSession | Session) -> SessionTransaction:
    """Return the transaction that just sent the target's lock."""
    transaction = innermost_transaction(session)
    if transaction is None:
        raise RuntimeError("account_lock_without_transaction")
    return transaction


def _trusted[S: (AsyncSession, Session)](session: S, kind: Literal["request", "worker"]) -> S:
    """Return ``session`` if core hands out exactly this kind of session; refuse anything else."""
    if not is_core_session(session, kind):
        raise RuntimeError("account_lock_untrusted_session")
    return session


def _still_holding(session: AsyncSession | Session, transaction: SessionTransaction) -> None:
    """Refuse when a pause ended the transaction that took the target's lock."""
    if not still_open(session, transaction):
        raise RuntimeError("account_lock_released_during_pause")


class AccountRowLock:
    """Lock an account's row through an API request's async session.

    Args:
        session: The async session whose transaction the calling service owns.
        pause: A test hook awaited at each ``LockPoint``; ``None`` in production.

    Raises:
        RuntimeError: ``session`` is not exactly an ``AsyncSession``.
    """

    __slots__ = ("_pause", "_session")

    def __init_subclass__(cls, **kwargs: object) -> None:
        """Refuse every subclass: a subclass could override the lock or the checks."""
        raise TypeError("account_row_lock_is_final")

    def __init__(self, session: AsyncSession, *, pause: AsyncLockPause | None = None) -> None:
        self._session = _trusted(session, "request")
        self._pause = pause

    async def _at(self, point: LockPoint, user_id: uuid.UUID) -> None:
        if self._pause is not None:
            await self._pause(point, user_id)

    async def acquire(self, user_id: uuid.UUID) -> User | None:
        """Lock the account's row and re-read it inside the lock.

        Args:
            user_id: The account to lock.

        Returns:
            The re-read account, or ``None`` when no such row exists (nothing is locked).

        Raises:
            RuntimeError: A pause ended the transaction holding the lock.
        """
        await self._at("before_target", user_id)
        locked = await self._session.execute(_lock_rows(User.id == user_id))
        if rowcount(locked) != 1:
            return None
        transaction = _holding(self._session)
        await self._at("target_locked", user_id)
        user = (await self._session.execute(_reread(user_id))).scalar_one()
        _still_holding(self._session, transaction)
        return user

    async def acquire_with_active_admins(self, user_id: uuid.UUID) -> User | None:
        """Lock every active, not deleted system administrator, then the account.

        Demoting or deactivating takes the administrators first and the target second,
        so two such requests always lock in the same order (system-design §鎖的順序).

        Args:
            user_id: The account to lock after the administrators.

        Returns:
            The re-read account, or ``None`` when no such row exists.

        Raises:
            RuntimeError: A pause ended the transaction holding the lock.
        """
        await self._at("before_admins", user_id)
        await self._session.execute(_lock_rows(*active_admin_conditions()))
        return await self.acquire(user_id)


class SyncAccountRowLock:
    """Lock an account's row through a worker's sync session.

    Args:
        session: The sync session whose transaction the calling job owns.
        pause: A test hook called at each ``LockPoint``; ``None`` in production.

    Raises:
        RuntimeError: ``session`` is not exactly a ``Session``.
    """

    __slots__ = ("_pause", "_session")

    def __init_subclass__(cls, **kwargs: object) -> None:
        """Refuse every subclass: a subclass could override the lock or the checks."""
        raise TypeError("account_row_lock_is_final")

    def __init__(self, session: Session, *, pause: SyncLockPause | None = None) -> None:
        self._session = _trusted(session, "worker")
        self._pause = pause

    def _at(self, point: LockPoint, user_id: uuid.UUID) -> None:
        if self._pause is not None:
            self._pause(point, user_id)

    def acquire(self, user_id: uuid.UUID) -> User | None:
        """Lock the account's row and re-read it inside the lock.

        Args:
            user_id: The account to lock.

        Returns:
            The re-read account, or ``None`` when no such row exists (nothing is locked).

        Raises:
            RuntimeError: A pause ended the transaction holding the lock.
        """
        self._at("before_target", user_id)
        locked = self._session.execute(_lock_rows(User.id == user_id))
        if rowcount(locked) != 1:
            return None
        transaction = _holding(self._session)
        self._at("target_locked", user_id)
        user = self._session.execute(_reread(user_id)).scalar_one()
        _still_holding(self._session, transaction)
        return user
