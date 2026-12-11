"""Lock an account in a test's own transaction through the account write gate.

Tests that call a ``LockedAccount`` write directly, without a service entering the gate
first, take the value from here. Only the gate mints a ``LockedAccount``, so this enters
``AccountWriteGate`` with the weakest requirement (``exists``); the value is valid only
in ``db``'s current transaction.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository import LockedAccount
from app.modules.account.service.account_gate import AccountRequirement, AccountWriteGate

__all__ = ["locked"]


async def locked(db: AsyncSession, user: User | uuid.UUID) -> LockedAccount:
    """Lock ``user``'s row in ``db``'s current transaction and return the locked account."""
    user_id = user if isinstance(user, uuid.UUID) else user.id
    return await AccountWriteGate(db).enter(user_id, AccountRequirement(state="exists"))
