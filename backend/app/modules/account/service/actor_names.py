"""The account module's public read of actor names for other modules (ADR-003 D12).

Another module that shows who did something calls ``actor_names`` with the caller's
session instead of reading ``users`` itself: ``users`` belongs to this module. A deleted
account is named by its deletion code only, the same rule the account change log follows
(spec 06-01; role-settings clarification Q6, Q11).
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from types import MappingProxyType

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.repository import UserRepository

__all__ = ["MAX_ACTOR_IDS", "ActorName", "actor_names"]

MAX_ACTOR_IDS = 100
"""The most identifiers one call may ask for; one page of any list is at most 100."""


@dataclass(frozen=True)
class ActorName:
    """How an actor is named now.

    Attributes:
        name: The account's current name; ``None`` once the account is deleted.
        deleted_code: The deletion code of a deleted account, otherwise ``None``.
    """

    name: str | None
    deleted_code: str | None


async def actor_names(
    db: AsyncSession, user_ids: Collection[uuid.UUID]
) -> Mapping[uuid.UUID, ActorName]:
    """Return how each of ``user_ids`` is named now, in one read.

    Only reads with the caller's session: nothing is written, committed or retried.
    An empty collection sends no query.

    Args:
        db: The caller's async session.
        user_ids: The accounts to name; at most ``MAX_ACTOR_IDS``.

    Returns:
        An immutable mapping from each found account to its ``ActorName``; an identifier
        with no account is left out rather than reported.

    Raises:
        ValueError: More than ``MAX_ACTOR_IDS`` identifiers were given (a caller's
            programming error), or an anonymised account holds no deletion code (corrupt
            data, a server fault).
    """
    if len(user_ids) > MAX_ACTOR_IDS:
        raise ValueError(f"actor_names reads at most {MAX_ACTOR_IDS} accounts at a time")
    if not user_ids:
        return MappingProxyType({})
    names: dict[uuid.UUID, ActorName] = {}
    for row in await UserRepository(db).names_of(user_ids):
        if row.anonymized_at is None:
            names[row.id] = ActorName(name=row.name, deleted_code=None)
        elif row.anonymized_code is None:
            raise ValueError("an anonymised account holds no deletion code")
        else:
            names[row.id] = ActorName(name=None, deleted_code=row.anonymized_code)
    return MappingProxyType(names)
