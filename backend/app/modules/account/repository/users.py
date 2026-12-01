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

    async def link_google_if_unchanged(
        self,
        user_id: uuid.UUID,
        *,
        credential_version: int,
        subject: str,
        google_email: str | None,
    ) -> bool:
        """Link the Google account unless the account changed since it was read.

        One conditional ``UPDATE`` that stores ``subject`` and ``google_email``, clears
        the local password and raises the credential version; it only matches while the
        account has no Google link and ``credential_version`` still equals what the
        caller read.

        Returns:
            Whether the row was updated.

        Raises:
            sqlalchemy.exc.IntegrityError: ``subject`` is linked to another account.
        """
        result = await self._session.execute(
            update(User)
            .where(
                User.id == user_id,
                User.google_subject.is_(None),
                User.credential_version == credential_version,
            )
            .values(
                google_subject=subject,
                google_email=google_email,
                hashed_password=None,
                credential_version=User.credential_version + 1,
            )
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1

    async def change_email_if_unchanged(
        self,
        user_id: uuid.UUID,
        *,
        credential_version: int,
        current_email: str,
        new_email: str,
    ) -> bool:
        """Change the account's Email unless the account changed since it was read.

        One conditional ``UPDATE`` that stores ``new_email`` and raises the credential
        version, so every access token of the account stops working; it only matches
        while ``credential_version`` and the Email still equal what the caller read.

        Returns:
            Whether the row was updated.

        Raises:
            sqlalchemy.exc.IntegrityError: Another account holds ``new_email``.
        """
        result = await self._session.execute(
            update(User)
            .where(
                User.id == user_id,
                User.credential_version == credential_version,
                User.email == current_email,
            )
            .values(email=new_email, credential_version=User.credential_version + 1)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1

    def add(self, user: User) -> None:
        """Stage a new account for insertion at the next flush."""
        self._session.add(user)
