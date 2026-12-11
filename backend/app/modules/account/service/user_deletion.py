"""Deleting an inactive account (spec 06-01 §刪除帳號; design D3, D5, D6, D7).

``UserDeletionService`` owns one transaction per deletion. It locks the target, reads it
again, and decides: no account is ``404``; an account already deleted is done (nothing
is written and the call succeeds, M4); the Seeder admin and an active account are
refused. Otherwise it issues a deletion code and, in the same transaction, anonymises
the row in place with a conditional ``UPDATE``, records the deletion request, ends every
session and clears its source, invalidates open password links, cancels a pending Email
change, leaves the avatar file to the daily reclaim through a candidate due at once,
writes ``user.deleted`` and clears the personal data of every audit record about the
account. Any failure rolls the whole deletion back.

A deletion code is 6 characters drawn with ``secrets.choice`` from the 31 upper-case
letters and digits left once ``0``, ``O``, ``1``, ``I`` and ``L`` are removed; it says
nothing about the account. A code already in use is drawn again, up to 5 times. Two
deletions that draw the same code at the same moment meet at the unique index
``ix_users_anonymized_code``: that ``IntegrityError`` becomes ``409
ACCOUNT_UPDATE_CONFLICT``, like a write conflict, and nothing is written.
"""

import secrets
import uuid
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Annotated, final

from fastapi import Depends
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.core.audit_registry import AUDIT_REGISTRY, AuditRegistry
from app.core.auth import Principal
from app.core.clock import Clock, utc_now
from app.core.db import get_db, is_write_conflict
from app.core.errors import NotFoundError
from app.modules.account.repository import (
    AccountChangeRepository,
    AnonymizedValues,
    AsyncAvatarReclaimRepository,
    EmailChangeRequestRepository,
    LockedAccount,
    ManagedUserRepository,
    PasswordTokenRepository,
    UserDeletionRequestRepository,
    UserRepository,
)
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    sealed_service,
)
from app.modules.account.service.avatar import AvatarReference
from app.modules.account.service.errors import (
    AccountUpdateConflictError,
    SeederProtectedError,
    UserNotDeactivatedError,
)
from app.modules.account.service.session import SessionService, get_session_service

__all__ = ["UserDeletionService", "get_user_deletion_service", "new_deletion_code"]

_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
_CODE_LENGTH = 6
_CODE_ATTEMPTS = 5
_STAND_IN_NAME = "已刪除的使用者"
"""The name stored over a deleted account's; never returned, never matched."""


def new_deletion_code() -> str:
    """Return a random 6-character deletion code from the 31-character alphabet."""
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(_CODE_LENGTH))


def _stand_in_email(user_id: uuid.UUID) -> str:
    """The Email stored over a deleted account's: unique per account, never deliverable."""
    return f"deleted-{user_id}@invalid"


@final
@sealed_service
class UserDeletionService:
    """Deletes inactive accounts for system administrators.

    Args:
        db: The request's session; committed or rolled back here.
        sessions: Ends sessions and clears their source; it stages the updates only.
        registry: The audit registry records are checked against.
        clock: The source of the one ``now`` each deletion uses (B13).
        code_source: Draws a candidate deletion code; ``new_deletion_code`` by default.
        users: Locks the target; built over ``db`` when omitted.
        managed: Reads the target, checks codes and anonymises; built over ``db`` when
            omitted.
        tokens: Invalidates password links; built over ``db`` when omitted.
        email_changes: Cancels a pending Email change; built over ``db`` when omitted.
        avatar_reclaims: Writes the avatar reclaim candidate; built over ``db`` when
            omitted.
        deletion_requests: Records the deletion; built over ``db`` when omitted.
        changes: Clears the audit personal data; built over ``db`` when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        sessions: SessionService,
        registry: AuditRegistry = AUDIT_REGISTRY,
        clock: Clock = utc_now,
        code_source: Callable[[], str] = new_deletion_code,
        users: UserRepository | None = None,
        managed: ManagedUserRepository | None = None,
        tokens: PasswordTokenRepository | None = None,
        email_changes: EmailChangeRequestRepository | None = None,
        avatar_reclaims: AsyncAvatarReclaimRepository | None = None,
        deletion_requests: UserDeletionRequestRepository | None = None,
        changes: AccountChangeRepository | None = None,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._sessions = sessions
        self._registry = registry
        self._clock = clock
        self._code_source = code_source
        self._users = users or UserRepository(db)
        self._managed = managed or ManagedUserRepository(db)
        self._tokens = tokens or PasswordTokenRepository(db)
        self._email_changes = email_changes or EmailChangeRequestRepository(db)
        self._avatar_reclaims = avatar_reclaims or AsyncAvatarReclaimRepository(db)
        self._deletion_requests = deletion_requests or UserDeletionRequestRepository(db)
        self._changes = changes or AccountChangeRepository(db)

    async def delete(self, principal: Principal, user_id: uuid.UUID) -> None:
        """Delete an inactive account; an account already deleted is left as it is.

        Args:
            principal: The caller; ``role`` is recorded as the actor's role.
            user_id: The account to delete.

        Side effects:
            For an inactive account, one commit: the row anonymised in place with a new
            deletion code and a raised credential version, a ``user_deletion_request``
            row, every session ended with its source cleared, open password links
            invalidated, a pending Email change cancelled, an avatar reclaim candidate due
            at once, a ``user.deleted`` record and every audit record about the account
            cleared of personal data. Nothing for an account already deleted.

        Raises:
            NotFoundError: No such account.
            SeederProtectedError: The account is the Seeder admin.
            UserNotDeactivatedError: The account is active.
            AccountUpdateConflictError: Another request changed the account meanwhile,
                or issued the same code at the same moment; nothing written.
            RuntimeError: Five codes in a row were taken; nothing written.
            AuditEntryError: The record does not match its registration (a bug).
        """
        now = self._clock()
        account = await self._run(self._enter(user_id))
        user = account.user
        if user.anonymized_at is not None:
            await self._db.rollback()
            return
        if user.is_seeder:
            await self._db.rollback()
            raise SeederProtectedError
        if user.is_active:
            await self._db.rollback()
            raise UserNotDeactivatedError
        avatar = AvatarReference.parse(user.avatar_url)
        code = await self._run(self._allocate_code())
        values = AnonymizedValues(
            code=code, email=_stand_in_email(user_id), name=_STAND_IN_NAME, anonymized_at=now
        )
        try:
            await self._anonymize(principal, account, values, avatar)
            await self._db.commit()
        except BaseException as exc:
            await self._db.rollback()
            if is_write_conflict(exc):
                raise AccountUpdateConflictError from None
            if isinstance(exc, IntegrityError) and await self._code_now_taken(code):
                raise AccountUpdateConflictError from None
            raise

    async def _run[T](self, step: Awaitable[T]) -> T:
        """Await ``step``; on any failure roll back, and turn a write conflict into ``409``."""
        try:
            return await step
        except BaseException as exc:
            await self._db.rollback()
            if is_write_conflict(exc):
                raise AccountUpdateConflictError from None
            raise

    async def _enter(self, user_id: uuid.UUID) -> LockedAccount:
        """Enter the gate for the target; a deleted account still passes (06-01 Q20)."""
        try:
            return await self._gate.enter(user_id, AccountRequirement(state="exists"))
        except AccountGateRefused:
            raise NotFoundError from None

    async def _allocate_code(self) -> str:
        """Draw codes until one is free, at most five times."""
        for _ in range(_CODE_ATTEMPTS):
            code = self._code_source()
            if not await self._managed.code_taken(code):
                return code
        raise RuntimeError("no free deletion code after five draws")

    async def _anonymize(
        self,
        principal: Principal,
        account: LockedAccount,
        values: AnonymizedValues,
        avatar: AvatarReference | None,
    ) -> None:
        """Stage every write of the deletion, in order; the caller commits."""
        now = values.anonymized_at
        if not await self._managed.anonymize_if_deactivated(account, values):
            raise AccountUpdateConflictError
        await self._deletion_requests.add(account, now)
        await self._sessions.revoke_all(account, now)
        await self._sessions.erase_source_info(account)
        await self._tokens.invalidate_open_for_user(account, now)
        await self._email_changes.delete_for_user(account)
        if avatar is not None:
            await self._avatar_reclaims.upsert(account, avatar.object_key, now, now)
        self._record(principal, account.id, now)
        await self._changes.clear_personal_data_of(account)

    def _record(self, principal: Principal, user_id: uuid.UUID, now: datetime) -> None:
        entry = AuditEntry(
            action="user.deleted",
            target_type="user",
            target_id=str(user_id),
            actor=AuditActor.user(principal.user_id, principal.role),
        )
        AuditRecorder(registry=self._registry, clock=lambda: now).record(self._db, entry)

    async def _code_now_taken(self, code: str) -> bool:
        """After a rollback, tell whether ``code`` is held by another account.

        An ``IntegrityError`` during the deletion is the unique code index only when
        another transaction has committed the same code; any other one stays a fault.
        The check reads the committed rows through a plain repository, not the injected
        one, whose earlier answer is what missed the other transaction's code.
        """
        try:
            return await ManagedUserRepository(self._db).code_taken(code)
        finally:
            await self._db.rollback()


def get_user_deletion_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
) -> UserDeletionService:
    """FastAPI dependency: a ``UserDeletionService`` over the request's session.

    The ``SessionService`` comes from its own dependency over the same request session
    (FastAPI caches ``get_db`` per request), so the revocation joins this transaction.
    """
    return UserDeletionService(db, sessions=sessions)
