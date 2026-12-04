"""Reads and writes ``users`` rows for user management (spec 06-01; B1, B5).

``ManagedUserRepository`` only sees accounts that were never anonymised (clarification
Q7). The keyword is matched as plain text: ``%``, ``_`` and the backslash are escaped with
a backslash, which the pattern declares as its escape character. Names are compared
through ``lower()``, which SQLite applies to ASCII letters only (technical default T10);
Emails are stored normalised, so both databases agree on them.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import ColumnElement, Select, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User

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
