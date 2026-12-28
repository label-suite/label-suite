"""Reads, adds and conditionally updates ``users`` rows (backend-agent-rules B1, B5)."""

import uuid
from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.modules.account.models import User
from app.modules.account.repository.locked_account import LockedAccount, ensure_held

# The user list's LIKE pattern, so both searches treat ``%``, ``_`` and the escape alike.
from app.modules.account.repository.managed_users import _ESCAPE, _contains

__all__ = [
    "MemberRow",
    "usable_account_ids",
    "UserNameRow",
    "UserRepository",
]


@dataclass(frozen=True)
class UserNameRow:
    """The four columns that name an account: what ``names_of`` reads, nothing more."""

    id: uuid.UUID
    name: str
    anonymized_at: datetime | None
    anonymized_code: str | None


@dataclass(frozen=True)
class MemberRow:
    """The columns that describe an account as a task member: nothing more is read."""

    id: uuid.UUID
    name: str
    email: str
    is_active: bool
    anonymized_at: datetime | None
    anonymized_code: str | None


_MEMBER_COLUMNS = (
    User.id,
    User.name,
    User.email,
    User.is_active,
    User.anonymized_at,
    User.anonymized_code,
)


def usable_account_ids(session: Session, user_ids: Collection[uuid.UUID]) -> frozenset[uuid.UUID]:
    """Return which of ``user_ids`` are active and not deleted, always with one query."""
    query = select(User.id).where(
        User.id.in_(sorted(user_ids)), User.is_active.is_(True), User.anonymized_at.is_(None)
    )
    return frozenset(session.scalars(query))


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

    async def member_rows(self, user_ids: Collection[uuid.UUID]) -> list[MemberRow]:
        """Return the member columns of the accounts in ``user_ids`` that exist, in one query.

        An identifier with no account is absent from the result.
        """
        result = await self._session.execute(
            select(*_MEMBER_COLUMNS).where(User.id.in_(sorted(user_ids)))
        )
        return [MemberRow(*row) for row in result]

    async def member_row_by_email(self, normalized: str) -> MemberRow | None:
        """Return the member columns of the undeleted account whose Email is ``normalized``."""
        result = await self._session.execute(
            select(*_MEMBER_COLUMNS).where(User.email == normalized, User.anonymized_at.is_(None))
        )
        row = result.one_or_none()
        return None if row is None else MemberRow(*row)

    async def search_members(
        self, keyword: str, exclude_ids: Collection[uuid.UUID], limit: int
    ) -> list[MemberRow]:
        """Return at most ``limit`` active, undeleted accounts matching ``keyword``.

        ``keyword`` matches part of the name or of the Email, in any letter case, with the
        LIKE metacharacters taken literally. Accounts in ``exclude_ids`` are left out. The
        result is ordered by name, then by identifier.
        """
        statement = select(*_MEMBER_COLUMNS).where(
            User.is_active.is_(True),
            User.anonymized_at.is_(None),
            or_(
                func.lower(User.name).like(_contains(keyword.lower()), escape=_ESCAPE),
                User.email.like(_contains(keyword.casefold()), escape=_ESCAPE),
            ),
        )
        if exclude_ids:
            statement = statement.where(User.id.not_in(sorted(exclude_ids)))
        result = await self._session.execute(statement.order_by(User.name, User.id).limit(limit))
        return [MemberRow(*row) for row in result]

    async def count(self) -> int:
        """Return how many accounts exist."""
        result = await self._session.execute(select(func.count()).select_from(User))
        return int(result.scalar_one())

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
