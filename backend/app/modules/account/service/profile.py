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
from typing import Annotated, BinaryIO, final

from anyio import to_thread
from fastapi import Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthenticationRequiredError
from app.core.config import Settings
from app.core.db import get_db, is_write_conflict
from app.core.errors import NotFoundError
from app.core.upload_storage import (
    UploadBatch,
    UploadNotFoundError,
    UploadStorage,
    UploadStorageError,
)
from app.modules.account.models import AccountEmailChangeRequest, User
from app.modules.account.repository import (
    AsyncAvatarReclaimRepository,
    EmailChangeRequestRepository,
    LockedAccount,
    UserRepository,
)
from app.modules.account.schemas import ProfileData, ProfileUpdateRequest
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    may_sign_in,
    sealed_service,
)
from app.modules.account.service.avatar import (
    AVATAR_POLICY,
    AvatarReference,
    avatar_scope,
    avatar_url,
)
from app.modules.account.service.avatar_reclaim import AvatarReclaimPolicy
from app.modules.account.service.email_change import EmailChangePolicy, pending_email_change
from app.modules.account.service.errors import AccountUpdateConflictError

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
    can_edit: bool,
    now: datetime,
) -> ProfileData:
    """Return the ten profile fields of ``user``; the Email masked, secrets as booleans.

    Args:
        user: The caller's account.
        pending: The account's pending Email change as stored, expired or not.
        policy: Gives the seconds until a resend.
        email_change_available: Whether this deployment has a mail service.
        can_edit: Whether the caller's ``account.profile.edit`` cell is on.
        now: The platform's current time; a change expiring at or before it is left out.
    """
    linked = user.google_subject is not None
    return ProfileData(
        name=user.name,
        contact_info=user.contact_info,
        masked_email=mask_email(user.email),
        avatar_url=avatar_url(user.id, user.avatar_url),
        has_password=user.hashed_password is not None,
        google_linked=linked,
        google_email=user.google_email if linked else None,
        pending_email_change=pending_email_change(pending, policy, now),
        email_change_available=email_change_available,
        can_edit=can_edit,
    )


@final
@sealed_service
class ProfileService:
    """Read and atomically update the caller's profile and private avatar reference.

    Args:
        db: The request's session.
        policy: Gives the seconds until a pending Email change may be resent.
        email_change_available: Whether this deployment has a mail service, answered
            as ``emailChangeAvailable``.
        storage: Private storage rooted at this deployment's configured directory.
        avatar_reclaim_policy: Gives the reclaim deadline for a detached avatar.
        users: Reads the account; a ``UserRepository`` over ``db`` when omitted.
        email_changes: Reads the pending Email change; over ``db`` when omitted.
        avatar_reclaims: Writes detached avatar candidates; over ``db`` when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        policy: EmailChangePolicy,
        email_change_available: bool,
        storage: UploadStorage,
        avatar_reclaim_policy: AvatarReclaimPolicy | None = None,
        users: UserRepository | None = None,
        email_changes: EmailChangeRequestRepository | None = None,
        avatar_reclaims: AsyncAvatarReclaimRepository | None = None,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._storage = storage
        self._policy = policy
        self._avatar_reclaim_policy = avatar_reclaim_policy or AvatarReclaimPolicy()
        self._email_change_available = email_change_available
        self._users = users or UserRepository(db)
        self._email_changes = email_changes or EmailChangeRequestRepository(db)
        self._avatar_reclaims = avatar_reclaims or AsyncAvatarReclaimRepository(db)
        self._gate = AccountWriteGate(db, pause=pause)

    async def get(self, user_id: uuid.UUID, now: datetime, *, can_edit: bool) -> ProfileData:
        """Return the account's profile as of ``now``.

        Args:
            user_id: The caller's account.
            now: The platform's current time, for the pending Email change.
            can_edit: Whether the caller's edit cell is on, as the router found out;
                answered as ``canEdit``.

        Raises:
            AuthenticationRequiredError: The account vanished, was deactivated or was
                deleted after authorization.
        """
        return await self._data(await self._account(user_id, fresh=True), now, can_edit=can_edit)

    async def update(
        self, user_id: uuid.UUID, name: str, contact_info: str, now: datetime
    ) -> ProfileData:
        """Store a new name and contact info and return the changed profile as of ``now``.

        Args:
            user_id: The caller's account.
            name: Already validated and trimmed by ``DisplayName``.
            contact_info: Already validated; stored as given.
            now: The platform's current time, for the pending Email change.

        Returns:
            The changed profile; ``canEdit`` is ``True``, because a save only gets here
            after the edit cell was found on.

        Side effects:
            Updates ``users.name``, ``users.contact_info`` and ``updated_at``; commits.

        Raises:
            AuthenticationRequiredError: The account vanished, was deactivated or was
                deleted after authorization; nothing written.
        """
        return await self._save(user_id, name, contact_info, now, change_avatar=False)

    async def update_avatar(
        self,
        user_id: uuid.UUID,
        fields: ProfileUpdateRequest,
        upload: tuple[BinaryIO, str] | None,
        now: datetime,
    ) -> ProfileData:
        """Replace or remove the avatar together with the validated text fields.

        Args:
            user_id: The caller's account.
            fields: Validated name, contact info, and avatar action.
            upload: Validated stream and media type for a replacement, or ``None``
                when the action removes the current avatar.
            now: Fixed transaction time used for the reclaim candidate deadline.

        Returns:
            The changed profile as of ``now``.

        Raises:
            AuthenticationRequiredError: The account vanished, was deactivated or was
                deleted after authorization; nothing written, the upload discarded.
            AccountUpdateConflictError: Another profile write committed first.
            UploadStorageError: The replacement could not be staged or published.
        """
        return await self._save(
            user_id, fields.name, fields.contact_info, now, change_avatar=True, upload=upload
        )

    async def open_avatar(self, user_id: uuid.UUID, version: str) -> tuple[BinaryIO, str]:
        """Open only the caller's current version. The response owns the returned stream."""
        user = await self._account(user_id, fresh=True)
        ref = AvatarReference.parse(user.avatar_url)
        if ref is None or ref.version(user_id) != version:
            raise NotFoundError
        try:
            stream = await to_thread.run_sync(
                self._storage.open, avatar_scope(user_id), ref.object_key
            )
        except UploadNotFoundError:
            raise NotFoundError from None
        return stream, ref.media_type

    async def _save(
        self,
        user_id: uuid.UUID,
        name: str,
        contact_info: str,
        now: datetime,
        *,
        change_avatar: bool,
        upload: tuple[BinaryIO, str] | None = None,
    ) -> ProfileData:
        batch = None
        reference = None
        committing = False
        try:
            if upload is not None:
                batch = await to_thread.run_sync(self._storage.begin, avatar_scope(user_id))
                saved = await to_thread.run_sync(batch.stage, *upload, AVATAR_POLICY)
                reference = AvatarReference.from_upload(saved).encode()
                await to_thread.run_sync(batch.publish)
            account = await self._enter(user_id)
            await self._users.set_profile(account, name, contact_info)
            if change_avatar:
                previous = AvatarReference.parse(account.user.avatar_url)
                await self._users.set_avatar(account, reference)
                if previous is not None and previous.encode() != reference:
                    await self._avatar_reclaims.upsert(
                        account,
                        previous.object_key,
                        now,
                        self._avatar_reclaim_policy.eligible_at(now),
                    )
            data = await self._data(account.user, now, can_edit=True)
            committing = True
            await self._db.commit()
        except BaseException as exc:
            conflict = is_write_conflict(exc)
            rejected = isinstance(exc, IntegrityError) and not exc.connection_invalidated
            if not committing or conflict or rejected:
                await self._rollback(batch)
            if conflict:
                raise AccountUpdateConflictError from None
            raise
        if batch is not None:
            await to_thread.run_sync(batch.retain)
        return data

    async def _enter(self, user_id: uuid.UUID) -> LockedAccount:
        """Enter the account write gate for the caller; refuse one that may not sign in.

        Authorization ran when the request started; an upload may take long enough for
        an administrator to deactivate or delete the account meanwhile. Checking inside
        the lock keeps such a save from writing personal data back over a deleted row.

        Raises:
            AuthenticationRequiredError: The account vanished, was deactivated or was
                deleted since the request was authorized.
        """
        try:
            return await self._gate.enter(user_id, AccountRequirement(state="may_sign_in"))
        except AccountGateRefused:
            raise AuthenticationRequiredError from None

    async def _rollback(self, batch: UploadBatch | None) -> None:
        try:
            await self._db.rollback()
        finally:
            if batch is not None:
                await to_thread.run_sync(_discard_batch, batch)

    async def _data(self, user: User, now: datetime, *, can_edit: bool) -> ProfileData:
        return profile_data(
            user,
            await self._email_changes.get_for_user(user.id),
            policy=self._policy,
            email_change_available=self._email_change_available,
            can_edit=can_edit,
            now=now,
        )

    async def _account(self, user_id: uuid.UUID, *, fresh: bool = False) -> User:
        """Read the caller's account; refuse one that may no longer sign in."""
        user = await self._users.get_by_id(user_id, fresh=fresh)
        if user is None or not may_sign_in(user):
            raise AuthenticationRequiredError
        return user


def _discard_batch(batch: UploadBatch) -> None:
    try:
        batch.rollback()
    except UploadStorageError:
        batch.rollback()


def get_profile_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> ProfileService:
    """FastAPI dependency: a ``ProfileService`` over the request's session.

    ``emailChangeAvailable`` comes from ``Settings.mail_configured()`` of
    ``app.state.settings``, the same check that refuses submitting a new Email.
    """
    settings: Settings = request.app.state.settings
    return ProfileService(
        db,
        policy=EmailChangePolicy(),
        email_change_available=settings.mail_configured(),
        storage=UploadStorage(settings.upload_storage_root),
    )
