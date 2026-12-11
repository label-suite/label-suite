"""Reads and writes ``users`` rows for user management (spec 06-01; B1, B5).

An account is in one of three states, derived from ``is_active`` and ``anonymized_at``:
``deleted`` is anonymised in place. The list holds active and inactive accounts unless
``deleted`` is asked for; a keyword only ever matches accounts that were never
anonymised, so a deleted account's stored stand-in name and Email match nothing. ``get``
reads any account, deleted or not. The keyword is matched as plain text: ``%``, ``_``
and the backslash are escaped with a backslash, which the pattern declares as its escape
character. Names are compared through ``lower()``, which SQLite applies to ASCII letters
only (technical default T10); Emails are stored normalised, so both databases agree on
them.

The writes are conditional ``UPDATE`` statements whose row count says whether they
matched. ``lock_active_admins`` locks every active, not anonymised system administrator
by assigning ``updated_at`` to itself: a row lock on PostgreSQL, the database write lock
on SQLite. A service that may change a role or a status calls it first, then locks the
target, so two such requests always lock in the same order.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import ColumnElement, Select, and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository.locked_account import LockedAccount, ensure_held
from app.modules.account.repository.results import rowcount
from app.modules.account.schemas import AccountStatus

__all__ = [
    "AnonymizedValues",
    "ManagedUserRepository",
    "UserFilters",
    "active_admin_conditions",
]

_ESCAPE = "\\"


@dataclass(frozen=True)
class UserFilters:
    """The list conditions; ``None`` means "any".

    Attributes:
        keyword: Part of the name or the Email, already trimmed; ``None`` or empty for
            no keyword.
        role: The system role to keep.
        state: One status to keep; ``None`` keeps active and inactive accounts, never
            deleted ones.
    """

    keyword: str | None = None
    role: str | None = None
    state: AccountStatus | None = None


@dataclass(frozen=True)
class AnonymizedValues:
    """What a deletion writes over an account's row.

    Attributes:
        code: The 6-character deletion code the account is shown by from now on.
        email: The stored stand-in Email, unique per account and never deliverable.
        name: The stored stand-in name.
        anonymized_at: When the account was deleted; also its ``updated_at``.
    """

    code: str
    email: str
    name: str
    anonymized_at: datetime


def _contains(value: str) -> str:
    """Return ``%value%`` with the three LIKE metacharacters escaped."""
    escaped = (
        value.replace(_ESCAPE, _ESCAPE * 2).replace("%", f"{_ESCAPE}%").replace("_", f"{_ESCAPE}_")
    )
    return f"%{escaped}%"


def _conditions(filters: UserFilters) -> list[ColumnElement[bool]]:
    conditions: list[ColumnElement[bool]] = []
    if filters.state == "deleted":
        conditions.append(User.anonymized_at.is_not(None))
    else:
        conditions.append(User.anonymized_at.is_(None))
        if filters.state is not None:
            conditions.append(User.is_active.is_(filters.state == "active"))
    if filters.keyword:
        conditions.append(User.anonymized_at.is_(None))
        conditions.append(
            or_(
                func.lower(User.name).like(_contains(filters.keyword.lower()), escape=_ESCAPE),
                User.email.like(_contains(filters.keyword.casefold()), escape=_ESCAPE),
            )
        )
    if filters.role is not None:
        conditions.append(User.role == filters.role)
    return conditions


class ManagedUserRepository:
    """Lists, locks and updates accounts for user management; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _filtered(self, filters: UserFilters) -> Select[User]:
        return select(User).where(and_(*_conditions(filters)))

    async def search(self, filters: UserFilters, limit: int, offset: int) -> list[User]:
        """Return one page of matching accounts, newest first, ``id`` descending on a tie."""
        result = await self._session.execute(
            self._filtered(filters)
            .order_by(User.created_at.desc(), User.id.desc())
            .limit(limit)
            .offset(offset)
        )
        return list(result.scalars())

    async def count(self, filters: UserFilters) -> int:
        """Return how many accounts match ``filters``."""
        result = await self._session.execute(
            select(func.count()).select_from(User).where(and_(*_conditions(filters)))
        )
        return int(result.scalar_one())

    async def get(self, user_id: uuid.UUID, *, fresh: bool = False) -> User | None:
        """Return the account, deleted (anonymised) or not; ``None`` if there is none.

        Args:
            user_id: The account.
            fresh: Reload the row even if this session already holds it.
        """
        return await self._session.get(User, user_id, populate_existing=fresh)

    async def lock_active_admins(self) -> int:
        """Lock every active, not anonymised system administrator's row; change nothing.

        Returns:
            How many rows were locked.
        """
        result = await self._session.execute(
            update(User)
            .where(*active_admin_conditions())
            .values(updated_at=User.updated_at)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)

    async def count_active_admins(self, *, excluding: uuid.UUID) -> int:
        """Return how many active, not anonymised system administrators besides ``excluding``."""
        result = await self._session.execute(
            select(func.count())
            .select_from(User)
            .where(*active_admin_conditions(), User.id != excluding)
        )
        return int(result.scalar_one())

    async def set_name(self, account: LockedAccount, name: str) -> bool:
        """Store ``name`` on the locked account; return whether its row was updated.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        return await self.set_name_by_user_id(account.id, name)

    async def set_name_by_user_id(self, user_id: uuid.UUID, name: str) -> bool:
        """Store ``name``; return whether the account's row was updated."""
        return await self._set(user_id, name=name)

    async def set_role(self, account: LockedAccount, role: str) -> bool:
        """Store ``role`` on the locked account; return whether its row was updated.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        return await self.set_role_by_user_id(account.id, role)

    async def set_role_by_user_id(self, user_id: uuid.UUID, role: str) -> bool:
        """Store ``role``; return whether the account's row was updated."""
        return await self._set(user_id, role=role)

    async def deactivate_if_active(self, account: LockedAccount) -> bool:
        """Deactivate the locked account if it is active; return whether it was.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        return await self.deactivate_if_active_by_user_id(account.id)

    async def deactivate_if_active_by_user_id(self, user_id: uuid.UUID) -> bool:
        """Deactivate the account and raise its credential version, if it is active.

        The new credential version stops every access token of the account at once.

        Returns:
            Whether the row was updated.
        """
        return await self._set(
            user_id,
            User.is_active.is_(True),
            is_active=False,
            credential_version=User.credential_version + 1,
        )

    async def activate_if_inactive(self, account: LockedAccount) -> bool:
        """Activate the locked account if it is inactive; return whether it was.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        return await self.activate_if_inactive_by_user_id(account.id)

    async def activate_if_inactive_by_user_id(self, user_id: uuid.UUID) -> bool:
        """Activate the account if it is inactive; return whether the row was updated."""
        return await self._set(user_id, User.is_active.is_(False), is_active=True)

    async def code_taken(self, code: str) -> bool:
        """Return whether another account already holds the deletion code ``code``."""
        result = await self._session.execute(
            select(User.id).where(User.anonymized_code == code).limit(1)
        )
        return result.first() is not None

    async def anonymize_if_deactivated(
        self, account: LockedAccount, values: AnonymizedValues
    ) -> bool:
        """Anonymise the locked account if it is deactivated; return whether it was.

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        ensure_held(account, self._session)
        return await self.anonymize_if_deactivated_by_user_id(account.id, values)

    async def anonymize_if_deactivated_by_user_id(
        self, user_id: uuid.UUID, values: AnonymizedValues
    ) -> bool:
        """Anonymise the account in place, if it is inactive, not anonymised and no Seeder.

        Clears the contact info, the avatar reference, the Google link and its Email and
        the local password, writes the stand-in name and Email, the code and the time,
        and raises the credential version. The role, ``is_active``, ``created_at``, the
        Seeder flag and the notification switches are left as they are.

        Returns:
            Whether the row was updated.

        Raises:
            IntegrityError: Another account already holds ``values.code`` (the unique
                index ``ix_users_anonymized_code``).
        """
        return await self._set(
            user_id,
            User.is_active.is_(False),
            User.anonymized_at.is_(None),
            User.is_seeder.is_(False),
            anonymized_at=values.anonymized_at,
            anonymized_code=values.code,
            name=values.name,
            email=values.email,
            contact_info="",
            avatar_url=None,
            google_subject=None,
            google_email=None,
            hashed_password=None,
            credential_version=User.credential_version + 1,
            updated_at=values.anonymized_at,
        )

    async def _set(
        self, user_id: uuid.UUID, *conditions: ColumnElement[bool], **values: object
    ) -> bool:
        result = await self._session.execute(
            update(User)
            .where(User.id == user_id, *conditions)
            .values(**values)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result) == 1


def active_admin_conditions() -> tuple[ColumnElement[bool], ...]:
    """The row conditions of an active, not anonymised system administrator."""
    return (
        User.role == "super_admin",
        User.is_active.is_(True),
        User.anonymized_at.is_(None),
    )
