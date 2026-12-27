"""The task module's one door to the accounts of its members (ADR-003 D12; design D13).

Member management names its members, searches accounts to add and finds an invited
person's account by Email. ``users`` belongs to the ``account`` module, so this is the only
place in ``task`` that calls ``account``'s public member functions; every other part of
the module reads accounts through here. It only reads with the caller's session.
"""

import uuid
from collections.abc import Collection, Mapping

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

import app.modules.account.service as account_service
from app.modules.account.service import MemberAccount

__all__ = ["MemberAccount", "accounts", "by_email", "search"]

_BATCH = account_service.MAX_MEMBER_ACCOUNT_IDS


async def accounts(
    db: AsyncSession, user_ids: Collection[uuid.UUID]
) -> Mapping[uuid.UUID, MemberAccount]:
    """Return each found account of ``user_ids``, read in batches the account module allows.

    Raises:
        ValueError: A deleted account holds no deletion code (corrupt data).
        sqlalchemy.exc.SQLAlchemyError: A read failed; passed on unchanged.
    """
    wanted = sorted(set(user_ids))
    found: dict[uuid.UUID, MemberAccount] = {}
    for start in range(0, len(wanted), _BATCH):
        found.update(await account_service.member_accounts(db, wanted[start : start + _BATCH]))
    return found


def usable(db: Session, user_ids: Collection[uuid.UUID]) -> frozenset[uuid.UUID]:
    """Return which accounts can sign in, over a sync session and always with one query.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; passed on unchanged.
    """
    return account_service.usable_accounts(db, user_ids)


async def by_email(db: AsyncSession, normalized_email: str) -> MemberAccount | None:
    """Return the undeleted account whose Email is ``normalized_email``, or ``None``.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; passed on unchanged.
    """
    return await account_service.member_account_by_email(db, normalized_email)


async def search(
    db: AsyncSession, keyword: str, *, exclude_ids: Collection[uuid.UUID], limit: int
) -> list[MemberAccount]:
    """Return at most ``limit`` active accounts whose name or Email holds ``keyword``.

    Raises:
        ValueError: ``limit`` is below 1.
        sqlalchemy.exc.SQLAlchemyError: The read failed; passed on unchanged.
    """
    return await account_service.search_member_accounts(
        db, keyword, exclude_ids=exclude_ids, limit=limit
    )
