"""Reads, adds and conditionally updates ``users`` rows (backend-agent-rules B1, B5)."""

import uuid

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository.results import rowcount

__all__ = [
    "UserRepository",
]


class UserRepository:
    """Reads and adds ``users`` rows.

    Args:
        session: The async session of the current request or command.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        """Return the account with this ID, or ``None``."""
        return await self._session.get(User, user_id)

    async def get_by_email(self, normalized: str) -> User | None:
        """Return the account whose stored (already normalised) Email equals ``normalized``."""
        result = await self._session.execute(select(User).where(User.email == normalized))
        return result.scalar_one_or_none()

    async def get_by_google_subject(self, subject: str) -> User | None:
        """Return the account linked to this Google ``sub``, or ``None``."""
        result = await self._session.execute(select(User).where(User.google_subject == subject))
        return result.scalar_one_or_none()

    async def get_seeder(self) -> User | None:
        """Return the Seeder admin, or ``None`` when there is none yet."""
        result = await self._session.execute(select(User).where(User.is_seeder.is_(True)))
        return result.scalar_one_or_none()

    async def count(self) -> int:
        """Return how many accounts exist."""
        result = await self._session.execute(select(func.count()).select_from(User))
        return int(result.scalar_one())

    async def set_password_if_unchanged(
        self,
        user_id: uuid.UUID,
        *,
        credential_version: int,
        current_hash: str | None,
        new_hash: str,
    ) -> bool:
        """Store ``new_hash`` unless the account changed since it was read.

        One conditional ``UPDATE``: it only matches while ``credential_version`` and the
        password hash still equal what the caller read (``IS NULL`` when there was no
        local password), so of two concurrent changes only the first one writes.

        Returns:
            Whether the row was updated.
        """
        same_hash = (
            User.hashed_password.is_(None)
            if current_hash is None
            else User.hashed_password == current_hash
        )
        result = await self._session.execute(
            update(User)
            .where(User.id == user_id, User.credential_version == credential_version, same_hash)
            .values(hashed_password=new_hash)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1

    def add(self, user: User) -> None:
        """Stage a new account for insertion at the next flush."""
        self._session.add(user)
