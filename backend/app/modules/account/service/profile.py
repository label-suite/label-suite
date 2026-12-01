"""The caller's own name and contact info (spec ``account-profile``, system-design D8).

``ProfileService`` reads and changes only the account it is given, which the router
takes from ``grant.principal``. The Email is masked here, so no response of the profile
ever carries the full Email. The profile also answers the caller's own pending Email
change, while it has not expired, and whether this deployment can change the Email at
all (email-change system-design D11, D12); the pending change is answered as the new
Email and the seconds until a resend, never its link, hash or expiry.
"""

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthenticationRequiredError
from app.core.config import Settings
from app.core.db import get_db
from app.modules.account.models import AccountEmailChangeRequest, User
from app.modules.account.repository import EmailChangeRequestRepository, UserRepository
from app.modules.account.schemas import ProfileData
from app.modules.account.service.email_change import EmailChangePolicy, pending_email_change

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


def profile_data(
    user: User,
    pending: AccountEmailChangeRequest | None,
    *,
    policy: EmailChangePolicy,
    email_change_available: bool,
    now: datetime,
) -> ProfileData:
    """Return the eight profile fields of ``user``; the Email masked, secrets as booleans.

    Args:
        user: The caller's account.
        pending: The account's pending Email change as stored, expired or not.
        policy: Gives the seconds until a resend.
        email_change_available: Whether this deployment has a mail service.
        now: The platform's current time; a change expiring at or before it is left out.
    """
    linked = user.google_subject is not None
    return ProfileData(
        name=user.name,
        contact_info=user.contact_info,
        masked_email=mask_email(user.email),
        has_password=user.hashed_password is not None,
        google_linked=linked,
        google_email=user.google_email if linked else None,
        pending_email_change=pending_email_change(pending, policy, now),
        email_change_available=email_change_available,
    )


class ProfileService:
    """Reads and changes the caller's own name and contact info; owns the commit.

    Args:
        db: The request's session.
        policy: Gives the seconds until a pending Email change may be resent.
        email_change_available: Whether this deployment has a mail service, answered
            as ``emailChangeAvailable``.
        users: Reads the account; a ``UserRepository`` over ``db`` when omitted.
        email_changes: Reads the pending Email change; over ``db`` when omitted.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        policy: EmailChangePolicy,
        email_change_available: bool,
        users: UserRepository | None = None,
        email_changes: EmailChangeRequestRepository | None = None,
    ) -> None:
        self._db = db
        self._policy = policy
        self._email_change_available = email_change_available
        self._users = users or UserRepository(db)
        self._email_changes = email_changes or EmailChangeRequestRepository(db)

    async def get(self, user_id: uuid.UUID, now: datetime) -> ProfileData:
        """Return the account's profile as of ``now``.

        Raises:
            AuthenticationRequiredError: The account vanished after authorization.
        """
        return await self._data(await self._account(user_id), now)

    async def update(
        self, user_id: uuid.UUID, name: str, contact_info: str, now: datetime
    ) -> ProfileData:
        """Store a new name and contact info and return the changed profile as of ``now``.

        Args:
            user_id: The caller's account.
            name: Already validated and trimmed by ``DisplayName``.
            contact_info: Already validated; stored as given.
            now: The platform's current time, for the pending Email change.

        Side effects:
            Updates ``users.name``, ``users.contact_info`` and ``updated_at``; commits.

        Raises:
            AuthenticationRequiredError: The account vanished after authorization.
        """
        user = await self._account(user_id)
        user.name = name
        user.contact_info = contact_info
        await self._db.commit()
        return await self._data(user, now)

    async def _data(self, user: User, now: datetime) -> ProfileData:
        return profile_data(
            user,
            await self._email_changes.get_for_user(user.id),
            policy=self._policy,
            email_change_available=self._email_change_available,
            now=now,
        )

    async def _account(self, user_id: uuid.UUID) -> User:
        user = await self._users.get_by_id(user_id)
        if user is None:
            raise AuthenticationRequiredError
        return user


def get_profile_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> ProfileService:
    """FastAPI dependency: a ``ProfileService`` over the request's session.

    ``emailChangeAvailable`` comes from ``Settings.mail_configured()`` of
    ``app.state.settings``, the same check that refuses submitting a new Email.
    """
    settings: Settings = request.app.state.settings
    return ProfileService(
        db, policy=EmailChangePolicy(), email_change_available=settings.mail_configured()
    )
