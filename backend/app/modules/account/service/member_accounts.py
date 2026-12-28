"""The account module's public reads of member accounts for the task module (ADR-003 D12).

Task member management searches accounts to add, names its members and finds an invited
person's account by Email. It calls these functions with its own session instead of
reading ``users``, which belongs to this module. A deleted account is named by its
deletion code only: no name and no Email, the same rule as ``actor_names``. Every function
only reads; nothing is written, committed or retried.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from types import MappingProxyType

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.modules.account.repository import MemberRow, UserRepository, usable_account_ids
from app.modules.account.service.account_codes import code_of

__all__ = [
    "MAX_MEMBER_ACCOUNT_IDS",
    "MemberAccount",
    "member_account_by_email",
    "member_accounts",
    "search_member_accounts",
    "usable_accounts",
]


MAX_MEMBER_ACCOUNT_IDS = 100
"""The most accounts ``member_accounts`` reads at a time: one page of members at most."""


@dataclass(frozen=True)
class MemberAccount:
    """An account as task member management sees it.

    Attributes:
        id: The account.
        name: The current name; ``None`` once the account is deleted.
        email: The current Email; ``None`` once the account is deleted.
        is_active: Whether the account is active; always ``False`` once it is deleted.
        deleted_code: The deletion code of a deleted account, otherwise ``None``.
    """

    id: uuid.UUID
    name: str | None
    email: str | None
    is_active: bool
    deleted_code: str | None

    @property
    def code(self) -> str:
        """Six characters to tell it from another account of the same name; not stored.

        Those of a deleted account are its deletion code.
        """
        return code_of(self.id) if self.deleted_code is None else self.deleted_code


def _account(row: MemberRow) -> MemberAccount:
    if row.anonymized_at is None:
        return MemberAccount(
            id=row.id, name=row.name, email=row.email, is_active=row.is_active, deleted_code=None
        )
    if row.anonymized_code is None:
        raise ValueError("an anonymised account holds no deletion code")
    return MemberAccount(
        id=row.id, name=None, email=None, is_active=False, deleted_code=row.anonymized_code
    )


async def member_accounts(
    db: AsyncSession, user_ids: Collection[uuid.UUID]
) -> Mapping[uuid.UUID, MemberAccount]:
    """Return each of ``user_ids`` as a member account, in one read.

    Args:
        db: The caller's async session; only read.
        user_ids: The accounts, at most ``MAX_MEMBER_ACCOUNT_IDS``; an empty collection
            sends no query.

    Returns:
        An immutable mapping from each found account to its ``MemberAccount``; an
        identifier with no account is left out.

    Raises:
        ValueError: More than ``MAX_MEMBER_ACCOUNT_IDS`` identifiers were given (a
            caller's programming error), or an anonymised account holds no deletion code
            (corrupt data).
        sqlalchemy.exc.SQLAlchemyError: The read failed; passed on unchanged.
    """
    if len(user_ids) > MAX_MEMBER_ACCOUNT_IDS:
        raise ValueError(
            f"member_accounts reads at most {MAX_MEMBER_ACCOUNT_IDS} accounts at a time"
        )
    if not user_ids:
        return MappingProxyType({})
    rows = await UserRepository(db).member_rows(user_ids)
    return MappingProxyType({row.id: _account(row) for row in rows})


def usable_accounts(db: Session, user_ids: Collection[uuid.UUID]) -> frozenset[uuid.UUID]:
    """Return which of ``user_ids`` can sign in: neither disabled nor deleted.

    It takes a sync session because background work decides by it too; a request passes it to
    ``AsyncSession.run_sync``. One query is sent whoever is asked about, nobody included.

    Args:
        db: The caller's sync session; only read.
        user_ids: The accounts.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; passed on unchanged.
    """
    return usable_account_ids(db, user_ids)


async def member_account_by_email(db: AsyncSession, normalized_email: str) -> MemberAccount | None:
    """Return the undeleted account whose Email is ``normalized_email``, or ``None``.

    A disabled account is returned with ``is_active`` false; a deleted one is never found.

    Args:
        db: The caller's async session; only read.
        normalized_email: An Email already normalised with ``core.email_identity``.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; passed on unchanged.
    """
    row = await UserRepository(db).member_row_by_email(normalized_email)
    return None if row is None else _account(row)


async def search_member_accounts(
    db: AsyncSession, keyword: str, *, exclude_ids: Collection[uuid.UUID], limit: int
) -> list[MemberAccount]:
    """Return at most ``limit`` active, undeleted accounts whose name or Email has ``keyword``.

    The match is on part of the text, in any letter case, with ``%`` and ``_`` taken
    literally; the result is ordered by name, then by identifier. A blank keyword finds
    no one, so the platform's accounts can never be listed whole.

    Args:
        db: The caller's async session; only read.
        keyword: The text to find; surrounding whitespace is ignored.
        exclude_ids: Accounts to leave out, such as those already holding the role.
        limit: The most accounts to return; at least 1.

    Raises:
        ValueError: ``limit`` is below 1 (a caller's programming error).
        sqlalchemy.exc.SQLAlchemyError: The read failed; passed on unchanged.
    """
    if limit < 1:
        raise ValueError("search_member_accounts needs a limit of at least 1")
    stripped = keyword.strip()
    if not stripped:
        return []
    rows = await UserRepository(db).search_members(stripped, exclude_ids, limit)
    return [_account(row) for row in rows]
