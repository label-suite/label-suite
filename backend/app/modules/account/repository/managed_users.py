"""Reads and writes ``users`` rows for user management (spec 06-01; B1, B5).

``ManagedUserRepository`` only sees accounts that were never anonymised (clarification
Q7). The keyword is matched as plain text: ``%``, ``_`` and the backslash are escaped with
a backslash, which the pattern declares as its escape character. Names are compared
through ``lower()``, which SQLite applies to ASCII letters only (technical default T10);
Emails are stored normalised, so both databases agree on them.

The writes are conditional ``UPDATE`` statements whose row count says whether they
matched. ``lock_active_admins`` locks every active, not anonymised system administrator
by assigning ``updated_at`` to itself: a row lock on PostgreSQL, the database write lock
on SQLite. A service that may change a role or a status calls it first, then locks the
target, so two such requests always lock in the same order.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import ColumnElement, Select, and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository.results import rowcount

__all__ = ["ManagedUserRepository", "UserFilters"]

_ESCAPE = "\\"


@dataclass(frozen=True)
class UserFilters:
    """The list conditions; ``None`` means "any".

    Attributes:
        keyword: Part of the name or the Email, already trimmed; ``None`` or empty for
            no keyword.
        role: The system role to keep.
        active: ``True`` for active accounts only, ``False`` for inactive ones only.
    """

    keyword: str | None = None
    role: str | None = None
    active: bool | None = None


def _contains(value: str) -> str:
    """Return ``%value%`` with the three LIKE metacharacters escaped."""
    escaped = (
        value.replace(_ESCAPE, _ESCAPE * 2).replace("%", f"{_ESCAPE}%").replace("_", f"{_ESCAPE}_")
    )
    return f"%{escaped}%"


def _conditions(filters: UserFilters) -> list[ColumnElement[bool]]:
    conditions: list[ColumnElement[bool]] = [User.anonymized_at.is_(None)]
    if filters.keyword:
        conditions.append(
            or_(
                func.lower(User.name).like(_contains(filters.keyword.lower()), escape=_ESCAPE),
                User.email.like(_contains(filters.keyword.casefold()), escape=_ESCAPE),
            )
        )
    if filters.role is not None:
        conditions.append(User.role == filters.role)
    if filters.active is not None:
        conditions.append(User.is_active.is_(filters.active))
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
        """Return the account unless it does not exist or was anonymised.

        Args:
            user_id: The account.
            fresh: Reload the row even if this session already holds it.
        """
        user = await self._session.get(User, user_id, populate_existing=fresh)
        return None if user is None or user.anonymized_at is not None else user

    async def lock_active_admins(self) -> int:
        """Lock every active, not anonymised system administrator's row; change nothing.

        Returns:
            How many rows were locked.
        """
        result = await self._session.execute(
            update(User)
            .where(*_active_admin())
            .values(updated_at=User.updated_at)
            .execution_options(synchronize_session=False)
        )
        return rowcount(result)

    async def count_active_admins(self, *, excluding: uuid.UUID) -> int:
        """Return how many active, not anonymised system administrators besides ``excluding``."""
        result = await self._session.execute(
            select(func.count()).select_from(User).where(*_active_admin(), User.id != excluding)
        )
        return int(result.scalar_one())

    async def set_name(self, user_id: uuid.UUID, name: str) -> bool:
        """Store ``name``; return whether the account's row was updated."""
        return await self._set(user_id, name=name)

    async def set_role(self, user_id: uuid.UUID, role: str) -> bool:
        """Store ``role``; return whether the account's row was updated."""
        return await self._set(user_id, role=role)

    async def deactivate_if_active(self, user_id: uuid.UUID) -> bool:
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

    async def activate_if_inactive(self, user_id: uuid.UUID) -> bool:
        """Activate the account if it is inactive; return whether the row was updated."""
        return await self._set(user_id, User.is_active.is_(False), is_active=True)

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


def _active_admin() -> tuple[ColumnElement[bool], ...]:
    return (
        User.role == "super_admin",
        User.is_active.is_(True),
        User.anonymized_at.is_(None),
    )
