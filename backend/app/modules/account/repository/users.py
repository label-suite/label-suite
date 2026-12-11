"""Reads, adds and conditionally updates ``users`` rows (backend-agent-rules B1, B5)."""

import uuid
from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import ColumnElement, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository.locked_account import LockedAccount, ensure_held
from app.modules.account.repository.results import rowcount

__all__ = [
    "UserNameRow",
    "UserRepository",
]


def _may_sign_in() -> tuple[ColumnElement[bool], ...]:
    """The row conditions of an account that may sign in: active, never anonymised.

    Every write a signed-in caller makes to their own row carries them, so a
    deactivation or deletion committed after the caller's read makes the write miss.
    """
    return (User.is_active.is_(True), User.anonymized_at.is_(None))


@dataclass(frozen=True)
class UserNameRow:
    """The four columns that name an account: what ``names_of`` reads, nothing more."""

    id: uuid.UUID
    name: str
    anonymized_at: datetime | None
    anonymized_code: str | None


class UserRepository:
    """Reads and adds ``users`` rows.

    Args:
        session: The async session of the current request or command.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_id(self, user_id: uuid.UUID, *, fresh: bool = False) -> User | None:
        """Return the account, optionally reloading a row already read during authorization."""
        return await self._session.get(User, user_id, populate_existing=fresh)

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

    async def names_of(self, user_ids: Collection[uuid.UUID]) -> list[UserNameRow]:
        """Return the naming columns of the accounts in ``user_ids`` that exist.

        Reads ``id``, ``name``, ``anonymized_at`` and ``anonymized_code`` only, in one
        query; an identifier with no account is absent from the result.
        """
        result = await self._session.execute(
            select(User.id, User.name, User.anonymized_at, User.anonymized_code).where(
                User.id.in_(sorted(user_ids))
            )
        )
        return [UserNameRow(*row) for row in result]

    async def count(self) -> int:
        """Return how many accounts exist."""
        result = await self._session.execute(select(func.count()).select_from(User))
        return int(result.scalar_one())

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
        while ``credential_version`` and the Email still equal what the caller read and
        the account is not deleted. Activity is not a condition: an administrator may
        change an inactive account's Email.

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
                User.anonymized_at.is_(None),
            )
            .values(email=new_email, credential_version=User.credential_version + 1)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1

    async def lock(self, user_id: uuid.UUID) -> bool:
        """Lock the account's row for this transaction, changing nothing.

        Assigns ``updated_at`` to itself on the row. Run it before any other write of the
        transaction, so the ``users`` row is always locked before the pending Email change.

        Returns:
            Whether the account exists; the row is locked only when ``True``.
        """
        return await self._lock_where(user_id)

    async def _lock_where(self, user_id: uuid.UUID, *conditions: ColumnElement[bool]) -> bool:
        """Assign ``updated_at`` to itself on the account's row if ``conditions`` hold."""
        result = await self._session.execute(
            update(User)
            .where(User.id == user_id, *conditions)
            .values(updated_at=User.updated_at)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1

    async def set_profile(self, account: LockedAccount, name: str, contact_info: str) -> None:
        """Store the locked account's name and contact information and flush.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        account.user.name, account.user.contact_info = name, contact_info
        await self._session.flush()

    async def set_avatar(self, account: LockedAccount, reference: str | None) -> None:
        """Store the locked account's avatar reference (``None`` removes it) and flush.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        account.user.avatar_url = reference
        await self._session.flush()

    async def set_password(self, account: LockedAccount, new_hash: str, *, bump: bool) -> None:
        """Store ``new_hash`` as the locked account's password and flush.

        Args:
            account: The locked account.
            new_hash: The new password hash.
            bump: Also raise the credential version by one from the value read inside
                the lock, so every access token of the account stops working.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        account.user.hashed_password = new_hash
        if bump:
            account.user.credential_version += 1
        await self._session.flush()

    async def link_google(
        self, account: LockedAccount, subject: str, google_email: str | None
    ) -> None:
        """Link the Google account, clear the local password, raise the version, and flush.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
            sqlalchemy.exc.IntegrityError: ``subject`` is linked to another account.
        """
        ensure_held(account, self._session)
        user = account.user
        user.google_subject, user.google_email, user.hashed_password = subject, google_email, None
        user.credential_version += 1
        await self._session.flush()

    async def change_google(
        self, account: LockedAccount, subject: str, google_email: str | None
    ) -> None:
        """Replace the linked Google account, raise the credential version, and flush.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
            sqlalchemy.exc.IntegrityError: ``subject`` is linked to another account.
        """
        ensure_held(account, self._session)
        account.user.google_subject, account.user.google_email = subject, google_email
        account.user.credential_version += 1
        await self._session.flush()

    async def set_google_email(self, account: LockedAccount, google_email: str | None) -> None:
        """Store the Email Google reported for the linked account and flush.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        account.user.google_email = google_email
        await self._session.flush()

    async def change_email(self, account: LockedAccount, new_email: str) -> None:
        """Store ``new_email``, raise the credential version, and flush.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
            sqlalchemy.exc.IntegrityError: Another account holds ``new_email``.
        """
        ensure_held(account, self._session)
        account.user.email = new_email
        account.user.credential_version += 1
        await self._session.flush()

    def add(self, user: User) -> None:
        """Stage a new account for insertion at the next flush."""
        self._session.add(user)
