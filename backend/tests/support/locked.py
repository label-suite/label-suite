"""Lock an account in a test's own transaction through the account write gate.

Tests that call a ``LockedAccount`` write directly, without a service entering the gate
first, take the value from here. Only the gate mints a ``LockedAccount``, so this enters
``AccountWriteGate`` with the weakest requirement (``exists``); the value is valid only
in ``db``'s current transaction.

Tests that interleave another connection with a gate pause the real row lock through the
gate's ``pause`` hook; ``pause_once`` runs one action the first time a lock point is
reached.

Unit tests without a database replace the whole gate instead: ``GateDouble`` and
``SyncGateDouble`` call a test's own ``acquire`` (which records what it likes), compare
the result with ``check_requirement`` exactly as the gate does, and hand back a
``StandIn``. A ``StandIn`` is not a ``LockedAccount`` and carries no seal, so a real
repository write refuses it with ``ForgedAccountLockError``; only stand-in repositories
accept it.
"""

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AsyncLockPause, LockPoint
from app.modules.account.service.account_gate import (
    AccountRequirement,
    AccountWriteGate,
    check_requirement,
)

__all__ = ["GateDouble", "StandIn", "SyncGateDouble", "locked", "pause_once"]


async def locked(db: AsyncSession, user: User | uuid.UUID) -> LockedAccount:
    """Lock ``user``'s row in ``db``'s current transaction and return the locked account."""
    user_id = user if isinstance(user, uuid.UUID) else user.id
    return await AccountWriteGate(db).enter(user_id, AccountRequirement(state="exists"))


def pause_once(point: LockPoint, action: Callable[[], Awaitable[None]] | None) -> AsyncLockPause:
    """Return a gate ``pause`` hook that awaits ``action`` the first time ``point`` is reached.

    Args:
        point: The lock point to pause at.
        action: What to run there once; ``None`` pauses nowhere.
    """
    pending = [] if action is None else [action]

    async def pause(at: LockPoint, _user_id: uuid.UUID) -> None:
        if at == point and pending:
            await pending.pop()()

    return pause


@dataclass(frozen=True)
class StandIn:
    """What a gate double hands back: the account, without being a ``LockedAccount``."""

    user: User

    @property
    def id(self) -> uuid.UUID:
        """The account's id."""
        return self.user.id


class GateDouble:
    """Stand in for ``AccountWriteGate`` in a unit test with no database.

    Args:
        acquire: The test's lock stand-in; returns the account, or ``None`` when missing.
    """

    def __init__(self, acquire: Callable[[uuid.UUID], Awaitable[User | None]]) -> None:
        self._acquire = acquire

    async def enter(
        self,
        user_id: uuid.UUID,
        requirement: AccountRequirement,
        *,
        with_active_admins: bool = False,
    ) -> StandIn:
        """Call ``acquire``, check ``requirement`` as the gate does, and return a stand-in."""
        user = await self._acquire(user_id)
        check_requirement(user, requirement)
        assert user is not None
        return StandIn(user)


class SyncGateDouble:
    """Stand in for ``SyncAccountWriteGate`` in a unit test with no database.

    Args:
        acquire: The test's lock stand-in; returns the account, or ``None`` when missing.
    """

    def __init__(self, acquire: Callable[[uuid.UUID], User | None]) -> None:
        self._acquire = acquire

    def enter(self, user_id: uuid.UUID, requirement: AccountRequirement) -> StandIn:
        """Call ``acquire``, check ``requirement`` as the gate does, and return a stand-in."""
        user = self._acquire(user_id)
        check_requirement(user, requirement)
        assert user is not None
        return StandIn(user)
