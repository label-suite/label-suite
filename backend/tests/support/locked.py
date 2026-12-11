"""Lock an account in a test's own transaction through the account write gate.

Tests that call a ``LockedAccount`` write directly, without a service entering the gate
first, take the value from here. Only the gate mints a ``LockedAccount``, so this enters
``AccountWriteGate`` with the weakest requirement (``exists``); the value is valid only
in ``db``'s current transaction.

Tests that interleave another connection with a gate pause the real row lock through the
gate's ``pause`` hook; ``pause_once`` runs one action the first time a lock point is
reached.

A service is handed the same hook through its own ``pause`` parameter; nothing stands in
for the gate, which every account service builds itself.
"""

import uuid
from collections.abc import Awaitable, Callable

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AsyncLockPause, LockPoint
from app.modules.account.service.account_gate import AccountRequirement, AccountWriteGate

__all__ = ["locked", "pause_once"]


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
