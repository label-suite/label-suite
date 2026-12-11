"""Lock an account in a test's own transaction, the way the account write gate would.

Tests that call a ``LockedAccount`` write directly, without a service entering the gate
first, take the value from here. It locks through ``AccountRowLock``, so the value is the
same kind the gate hands out and is valid only in ``db``'s current transaction.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AccountRowLock

__all__ = ["locked"]


async def locked(db: AsyncSession, user: User | uuid.UUID) -> LockedAccount:
    """Lock ``user``'s row in ``db``'s current transaction and return the locked account."""
    user_id = user if isinstance(user, uuid.UUID) else user.id
    account = await AccountRowLock(db).acquire(user_id)
    assert account is not None, "the account to lock does not exist"
    return account
