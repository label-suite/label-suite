"""The caller's own name and contact info (spec ``account-profile``, system-design D8).

``ProfileService`` reads and changes only the account it is given, which the router
takes from ``grant.principal``. The Email is masked here, so no response of the profile
ever carries the full Email.
"""

import uuid
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthenticationRequiredError
from app.core.db import get_db
from app.modules.account.models import User
from app.modules.account.repository import UserRepository
from app.modules.account.schemas import ProfileData

__all__ = ["MASK", "ProfileService", "get_profile_service", "mask_email", "profile_data"]

MASK = "***"
"""What replaces the hidden part of the local part, whatever its length."""

_LONG_LOCAL_PART = 3


def mask_email(email: str) -> str:
    """Return ``email`` with most of its local part hidden (api-contract §getCurrentProfile).

    The last ``@`` splits the local part from the domain. A local part longer than
    three code points keeps its first three, a shorter one only its first; the fixed
    ``***`` follows whatever was hidden, so the length is not revealed. The domain is
    kept whole.

    Args:
        email: A stored, normalised Email; it has at least one ``@``.
    """
    local, _, domain = email.rpartition("@")
    kept = local[:_LONG_LOCAL_PART] if len(local) > _LONG_LOCAL_PART else local[:1]
    return f"{kept}{MASK}@{domain}"


def profile_data(user: User) -> ProfileData:
    """Return the six profile fields of ``user``; the Email masked, secrets as booleans."""
    linked = user.google_subject is not None
    return ProfileData(
        name=user.name,
        contact_info=user.contact_info,
        masked_email=mask_email(user.email),
        has_password=user.hashed_password is not None,
        google_linked=linked,
        google_email=user.google_email if linked else None,
    )


class ProfileService:
    """Reads and changes the caller's own name and contact info; owns the commit.

    Args:
        db: The request's session.
        users: Reads the account; a ``UserRepository`` over ``db`` when omitted.
    """

    def __init__(self, db: AsyncSession, *, users: UserRepository | None = None) -> None:
        self._db = db
        self._users = users or UserRepository(db)

    async def get(self, user_id: uuid.UUID) -> ProfileData:
        """Return the account's profile.

        Raises:
            AuthenticationRequiredError: The account vanished after authorization.
        """
        return profile_data(await self._account(user_id))

    async def update(self, user_id: uuid.UUID, name: str, contact_info: str) -> ProfileData:
        """Store a new name and contact info and return the changed profile.

        Args:
            user_id: The caller's account.
            name: Already validated and trimmed by ``DisplayName``.
            contact_info: Already validated; stored as given.

        Side effects:
            Updates ``users.name``, ``users.contact_info`` and ``updated_at``; commits.

        Raises:
            AuthenticationRequiredError: The account vanished after authorization.
        """
        user = await self._account(user_id)
        user.name = name
        user.contact_info = contact_info
        await self._db.commit()
        return profile_data(user)

    async def _account(self, user_id: uuid.UUID) -> User:
        user = await self._users.get_by_id(user_id)
        if user is None:
            raise AuthenticationRequiredError
        return user


def get_profile_service(db: Annotated[AsyncSession, Depends(get_db)]) -> ProfileService:
    """FastAPI dependency: a ``ProfileService`` over the request's session."""
    return ProfileService(db)
