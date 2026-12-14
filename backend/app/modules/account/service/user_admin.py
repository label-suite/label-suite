"""Editing, deactivating and activating accounts (spec 06-01; design D4, D6, D7).

``UserAdminService`` owns one transaction per operation and has no outside call. An
operation that may take a system administrator away (a demotion, any status change)
first locks every active system administrator, then the target, then reads the target
again: the Seeder admin is never deactivated or demoted, and the platform always keeps
one active system administrator. Two such requests always lock in that order, so they
wait for each other instead of both passing the check.

An Email change or a deactivation, in the same transaction, raises the credential
version, ends every session without a logout time, invalidates open password links and
cancels a pending self-service Email change. Each real change adds its audit record to
that transaction, so a record that cannot be written fails the whole operation; a save
that changes nothing writes nothing. The actor's role is the request's ``Principal.role``,
read before any write, so an administrator who demotes themselves is recorded as
``super_admin``. A write conflict rolls back and becomes ``409 ACCOUNT_UPDATE_CONFLICT``.
A deleted account is refused with ``409 ACCOUNT_USER_DELETED`` right after the locked
re-read, before any value is compared, so even a save or status change that would change
nothing is refused.
"""

import uuid
from collections.abc import Awaitable, Mapping
from datetime import datetime
from typing import Annotated, final

from fastapi import Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder, AuditValue
from app.core.audit_registry import AUDIT_REGISTRY, AuditRegistry
from app.core.auth import Principal, SystemRole
from app.core.clock import Clock, utc_now
from app.core.config import Settings
from app.core.db import get_db, is_write_conflict
from app.core.errors import NotFoundError
from app.modules.account.models import User
from app.modules.account.repository import (
    EmailChangeRequestRepository,
    LockedAccount,
    ManagedUserRepository,
    PasswordTokenRepository,
    UserRepository,
)
from app.modules.account.schemas import UpdatedUserData
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    sealed_service,
)
from app.modules.account.service.errors import (
    AccountUpdateConflictError,
    LastAdminError,
    SeederProtectedError,
    UserDeletedError,
    UserEmailExistsError,
)
from app.modules.account.service.session import (
    SessionRevocation,
    SessionService,
    get_session_service,
)
from app.modules.account.service.user_directory import managed_user_data

__all__ = ["UserAdminService", "get_user_admin_service"]


@final
@sealed_service
class UserAdminService:
    """Edits, deactivates and activates accounts for system administrators.

    Args:
        db: The request's session; committed or rolled back here.
        sessions: Revokes every session of an account; it stages the update only.
        mail_configured: Whether this deployment has a mail service.
        registry: The audit registry records are checked against.
        clock: The source of the one ``now`` each operation uses (B13).
        users: Locks, reads and changes the Email; built over ``db`` when omitted.
        managed: Locks administrators and changes name, role and status; built over
            ``db`` when omitted.
        tokens: Invalidates password links; built over ``db`` when omitted.
        email_changes: Cancels a pending Email change; built over ``db`` when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        sessions: SessionRevocation,
        mail_configured: bool,
        registry: AuditRegistry = AUDIT_REGISTRY,
        clock: Clock = utc_now,
        users: UserRepository | None = None,
        managed: ManagedUserRepository | None = None,
        tokens: PasswordTokenRepository | None = None,
        email_changes: EmailChangeRequestRepository | None = None,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._sessions = sessions
        self._mail_configured = mail_configured
        self._registry = registry
        self._clock = clock
        self._users = users or UserRepository(db)
        self._managed = managed or ManagedUserRepository(db)
        self._tokens = tokens or PasswordTokenRepository(db)
        self._email_changes = email_changes or EmailChangeRequestRepository(db)

    async def update(
        self, principal: Principal, user_id: uuid.UUID, name: str, email: str, role: SystemRole
    ) -> UpdatedUserData:
        """Save the edit form: name, Email and system role.

        Args:
            principal: The caller; ``role`` is recorded as the actor's role.
            user_id: The account to edit.
            name: The trimmed name.
            email: The normalised Email; the current one is no change.
            role: The system role.

        Returns:
            The saved account; ``this_device_signed_out`` when the caller changed their
            own Email.

        Side effects:
            One commit when anything changed: the changed fields, a ``user.updated``
            record for a name or Email change and a ``user.role_changed`` record for a
            role change; an Email change also ends the account's sessions, invalidates
            its password links and cancels its pending Email change. Nothing is sent.

        Raises:
            NotFoundError: No such account.
            UserDeletedError: The account was deleted; nothing compared or written.
            SeederProtectedError: Demoting the Seeder admin.
            LastAdminError: Demoting the last active system administrator.
            UserEmailExistsError: Another account holds the Email.
            AccountUpdateConflictError: Another request changed the account meanwhile.
            AuditEntryError: A record does not match its registration (a bug).
        """
        now = self._clock()
        recorder = AuditRecorder(registry=self._registry, clock=lambda: now)
        actor = AuditActor.user(principal.user_id, principal.role)
        account = await self._run(self._enter(user_id, with_active_admins=role == "user"))
        user = account.user
        before: dict[str, AuditValue] = {"name": user.name, "email": user.email}
        after: dict[str, AuditValue] = {"name": name, "email": email}
        old_role, email_changed = user.role, email != user.email
        if before == after and role == old_role:
            await self._db.rollback()
            return await self._data(user_id, signed_out=False)
        if role != old_role and role == "user":
            await self._run(self._check_may_lose_admin(user))
        if email_changed:
            await self._run(self._change_email(account, email, now))
        if name != user.name:
            await self._run(self._managed.set_name(account, name))
        if role != old_role:
            await self._run(self._managed.set_role(account, role))
        self._record(recorder, "user.updated", user_id, actor, before, after)
        self._record(
            recorder, "user.role_changed", user_id, actor, {"role": old_role}, {"role": role}
        )
        await self._run(self._db.commit())
        return await self._data(user_id, signed_out=email_changed and user_id == principal.user_id)

    async def set_status(
        self, principal: Principal, user_id: uuid.UUID, *, active: bool
    ) -> UpdatedUserData:
        """Deactivate or activate an account.

        Args:
            principal: The caller; ``role`` is recorded as the actor's role.
            user_id: The account; may be the caller's own.
            active: The status the account should have.

        Returns:
            The account; ``this_device_signed_out`` when the caller deactivated
            themselves.

        Side effects:
            Nothing when the account already has that status. Otherwise one commit:
            the status and a ``user.deactivated`` or ``user.activated`` record; a
            deactivation also raises the credential version, ends every session without
            a logout time, invalidates password links and cancels a pending Email
            change. Activating restores none of these.

        Raises:
            NotFoundError: No such account.
            UserDeletedError: The account was deleted, whatever ``active`` asks for.
            SeederProtectedError: Deactivating the Seeder admin.
            LastAdminError: Deactivating the last active system administrator.
            AccountUpdateConflictError: Another request changed the account meanwhile.
            AuditEntryError: The record does not match its registration (a bug).
        """
        now = self._clock()
        account = await self._run(self._enter(user_id, with_active_admins=True))
        user = account.user
        if user.is_active == active:
            await self._db.rollback()
            return await self._data(user_id, signed_out=False)
        if active:
            changed = await self._run(self._managed.activate_if_inactive(account))
        else:
            await self._run(self._check_may_lose_admin(user))
            changed = await self._run(self._managed.deactivate_if_active(account))
            await self._run(self._end_access(account, now))
        if not changed:
            await self._db.rollback()
            raise AccountUpdateConflictError
        action = "user.activated" if active else "user.deactivated"
        self._record(
            AuditRecorder(registry=self._registry, clock=lambda: now),
            action,
            user_id,
            AuditActor.user(principal.user_id, principal.role),
            {"is_active": not active},
            {"is_active": active},
        )
        await self._run(self._db.commit())
        return await self._data(user_id, signed_out=not active and user_id == principal.user_id)

    async def _run[T](self, step: Awaitable[T]) -> T:
        """Await ``step``; on any failure roll back, and turn a write conflict into ``409``."""
        try:
            return await step
        except BaseException as exc:
            await self._db.rollback()
            if is_write_conflict(exc):
                raise AccountUpdateConflictError from None
            raise

    async def _enter(self, user_id: uuid.UUID, *, with_active_admins: bool) -> LockedAccount:
        """Enter the gate for the target; refuse one that is missing or deleted.

        ``with_active_admins`` locks every active system administrator first, for a
        change that may take an administrator away (system-design §鎖的順序).
        """
        try:
            return await self._gate.enter(
                user_id,
                AccountRequirement(state="not_deleted"),
                with_active_admins=with_active_admins,
            )
        except AccountGateRefused as refused:
            if refused.failure == "missing":
                raise NotFoundError from None
            raise UserDeletedError from None

    async def _check_may_lose_admin(self, user: User) -> None:
        """Refuse to take away the Seeder admin or the last active system administrator."""
        if user.is_seeder:
            raise SeederProtectedError
        if user.role == "super_admin" and user.is_active:
            if await self._managed.count_active_admins(excluding=user.id) == 0:
                raise LastAdminError

    async def _change_email(self, account: LockedAccount, email: str, now: datetime) -> None:
        if await self._users.get_by_email(email) is not None:
            raise UserEmailExistsError
        try:
            await self._users.change_email(account, email)
        except IntegrityError:
            raise UserEmailExistsError from None
        await self._end_access(account, now)

    async def _end_access(self, account: LockedAccount, now: datetime) -> None:
        """End the account's sessions, password links and pending Email change."""
        await self._sessions.revoke_all(account, now)
        await self._tokens.invalidate_open_for_user(account, now)
        await self._email_changes.delete_for_user(account)

    def _record(
        self,
        recorder: AuditRecorder,
        action: str,
        user_id: uuid.UUID,
        actor: AuditActor,
        before: Mapping[str, AuditValue],
        after: Mapping[str, AuditValue],
    ) -> None:
        """Add the record; ``record`` adds nothing when no value changed."""
        entry = AuditEntry(
            action=action,
            target_type="user",
            target_id=str(user_id),
            actor=actor,
            before=before,
            after=after,
        )
        recorder.record(self._db, entry)

    async def _data(self, user_id: uuid.UUID, *, signed_out: bool) -> UpdatedUserData:
        user = await self._managed.get(user_id, fresh=True)
        if user is None:
            raise NotFoundError
        data = managed_user_data(user, mail_configured=self._mail_configured)
        return UpdatedUserData(user=data, this_device_signed_out=signed_out)


def get_user_admin_service(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
) -> UserAdminService:
    """FastAPI dependency: a ``UserAdminService`` over the request's session.

    The ``SessionService`` comes from its own dependency over the same request session
    (FastAPI caches ``get_db`` per request), so the revocation joins this transaction.
    """
    settings: Settings = request.app.state.settings
    return UserAdminService(db, sessions=sessions, mail_configured=settings.mail_configured())
