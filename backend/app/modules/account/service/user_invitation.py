"""Creating accounts and resending set-password mail (spec 06-01; design D2, D3).

The specification needs "a mail that cannot go out writes nothing", and audit records
can only be added, never removed, so ``UserInvitationService`` sends first and writes
second. This is the documented exception to backend-agent-rules B4 (no outside call
inside a transaction, mail after the commit): the read-only checks end their
transaction, the mail is sent once with ``MailService.send_now`` (10-second timeout, no
retry) while no transaction is open, and only ``SENT`` or ``NOT_CONFIGURED`` opens a new
transaction that writes the account or the new link with its audit record. ``FAILED``
writes nothing. ``NOT_CONFIGURED`` hands the link to the server's dedicated log only
after the commit, so the logged link always exists.

A write failing after a sent mail (a concurrent account with the same Email, a broken
database) leaves the recipient with a link that does not open; that is the accepted
cost (``backend-modules.mdx`` §已知限制).
"""

import uuid
from collections.abc import Callable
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
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.core.tokens import hash_token, new_opaque_token
from app.mail import MailService, OutcomeStatus, record_unsent_link
from app.modules.account.models import AccountPasswordToken, User
from app.modules.account.repository import (
    LockedAccount,
    ManagedUserRepository,
    PasswordTokenRepository,
    UserRepository,
)
from app.modules.account.schemas import (
    CreatedUserData,
    PasswordSetupMailData,
    SetupMailDelivery,
)
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    sealed_service,
)
from app.modules.account.service.errors import (
    SetupMailFailedError,
    SetupNotPendingError,
    UserDeletedError,
    UserEmailExistsError,
)
from app.modules.account.service.password_setup_mail import (
    MAIL_KIND,
    PasswordSetupMailComposer,
    PasswordSetupPolicy,
)
from app.modules.account.service.user_directory import managed_user_data, password_setup_pending

__all__ = ["UserInvitationService", "get_user_invitation_service"]


def _may_resend(user: User) -> bool:
    """A link can be resent only to an active account still waiting for one (Q2, Q5)."""
    return user.is_active and password_setup_pending(user)


@final
@sealed_service
class UserInvitationService:
    """Creates accounts and resends set-password mail, sending before writing.

    Args:
        db: The request's session; committed or rolled back here.
        mail: Sends the mail once, now.
        composer: Builds the set-password mail and its link.
        policy: The link lifetime.
        registry: The audit registry records are checked against.
        clock: The source of the one ``now`` each operation uses (B13).
        users: Reads by Email, locks and adds accounts; built over ``db`` when omitted.
        managed: Reads an account that was never anonymised; built over ``db`` when
            omitted.
        tokens: Invalidates and adds links; built over ``db`` when omitted.
        unsent_link: Receives the link when no mail service is configured;
            ``record_unsent_link`` when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        mail: MailService,
        composer: PasswordSetupMailComposer,
        policy: PasswordSetupPolicy,
        registry: AuditRegistry = AUDIT_REGISTRY,
        clock: Clock = utc_now,
        users: UserRepository | None = None,
        managed: ManagedUserRepository | None = None,
        tokens: PasswordTokenRepository | None = None,
        unsent_link: Callable[[str, str], None] = record_unsent_link,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._mail = mail
        self._composer = composer
        self._policy = policy
        self._registry = registry
        self._clock = clock
        self._users = users or UserRepository(db)
        self._managed = managed or ManagedUserRepository(db)
        self._tokens = tokens or PasswordTokenRepository(db)
        self._unsent_link = unsent_link

    async def create(
        self, principal: Principal, name: str, email: str, role: SystemRole
    ) -> CreatedUserData:
        """Create an active account without a password and send its set-password mail.

        Args:
            principal: The caller; ``role`` is recorded as the actor's role.
            name: The trimmed name.
            email: The normalised Email.
            role: The system role.

        Returns:
            The new account and whether its mail was sent; never the link.

        Side effects:
            Ends the read transaction, sends one mail, then one commit: the account, a
            24-hour ``invite`` link (its hash only) and a ``user.created`` record. With no
            mail service the link goes to the dedicated log after the commit.

        Raises:
            UserEmailExistsError: An account holds the Email, before sending (no mail),
                or one appeared while the mail went out (nothing written).
            SetupMailFailedError: The mail did not go out; nothing written.
            AuditEntryError: The record does not match its registration (a bug).
        """
        now = self._clock()
        if await self._users.get_by_email(email) is not None:
            await self._db.rollback()
            raise UserEmailExistsError
        # Send before writing: the 06-01 exception row of backend-agent-rules.mdx B4. The
        # read transaction ends here, so no lock is held while the mail goes out.
        await self._db.rollback()
        user_id, raw = uuid.uuid4(), new_opaque_token()
        link = self._composer.link_for(raw)
        delivery = await self._send(email, name, link)
        user = User(
            id=user_id,
            email=email,
            name=name,
            contact_info="",
            hashed_password=None,
            role=role,
            is_active=True,
            created_at=now,
            updated_at=now,
            credential_version=0,
            is_seeder=False,
        )
        after: dict[str, AuditValue] = {
            "name": name,
            "email": email,
            "role": role,
            "is_active": True,
        }
        try:
            self._users.add(user)
            await self._db.flush()
            # Just inserted, so it exists; a refusal is a programming error.
            account = await self._gate.enter(user_id, AccountRequirement(state="exists"))
            self._add_link(account, raw, now)
            self._record(principal, user_id, "user.created", now, after, delivery)
            await self._db.commit()
        except BaseException as exc:
            await self._db.rollback()
            if isinstance(exc, IntegrityError) and await self._users.get_by_email(email):
                await self._db.rollback()
                raise UserEmailExistsError from None
            raise
        self._hand_over(delivery, link)
        data = managed_user_data(user, mail_configured=delivery == "sent")
        return CreatedUserData(user=data, setup_mail=delivery)

    async def resend(self, principal: Principal, user_id: uuid.UUID) -> PasswordSetupMailData:
        """Send a new set-password link to an active account still waiting for one.

        Args:
            principal: The caller; ``role`` is recorded as the actor's role.
            user_id: The account.

        Returns:
            Whether the mail was sent; never the link.

        Side effects:
            Ends the read transaction, sends one mail, then one commit that re-reads the
            locked account, invalidates its open links, adds a new 24-hour ``invite`` link
            and a ``user.setup_mail_resent`` record. With no mail service the link goes to
            the dedicated log after the commit.

        Raises:
            NotFoundError: No such account.
            UserDeletedError: The account was deleted; checked before whether it waits
                for a link, so no mail goes out.
            SetupNotPendingError: The account has a password or a Google link, is
                inactive, or changed while the mail went out; nothing written.
            SetupMailFailedError: The mail did not go out; the old link still works.
            AuditEntryError: The record does not match its registration (a bug).
        """
        now = self._clock()
        user = await self._managed.get(user_id)
        if user is None:
            await self._db.rollback()
            raise NotFoundError
        if user.anonymized_at is not None:
            await self._db.rollback()
            raise UserDeletedError
        if not _may_resend(user):
            await self._db.rollback()
            raise SetupNotPendingError
        name, email = user.name, user.email
        # Send before writing (backend-agent-rules.mdx B4, the 06-01 exception row).
        await self._db.rollback()
        raw = new_opaque_token()
        link = self._composer.link_for(raw)
        delivery = await self._send(email, name, link)
        try:
            account = await self._recheck(user_id, email)
            await self._tokens.invalidate_open_for_user(account, now)
            self._add_link(account, raw, now)
            self._record(principal, user_id, "user.setup_mail_resent", now, {}, delivery)
            await self._db.commit()
        except BaseException:
            await self._db.rollback()
            raise
        self._hand_over(delivery, link)
        return PasswordSetupMailData(setup_mail=delivery)

    async def _send(self, to: str, name: str, link: str) -> SetupMailDelivery:
        """Send the mail once, outside any transaction; raise when it did not go out."""
        outcome = await self._mail.send_now(self._composer.setup(to, name, link))
        if outcome.status is OutcomeStatus.FAILED:
            raise SetupMailFailedError
        return "sent" if outcome.status is OutcomeStatus.SENT else "not_configured"

    async def _recheck(self, user_id: uuid.UUID, email: str) -> LockedAccount:
        """Enter the gate and refuse unless the account still waits for a link at ``email``."""
        try:
            account = await self._gate.enter(
                user_id, AccountRequirement(state="not_deleted", email=email)
            )
        except AccountGateRefused as refused:
            if refused.failure == "missing":
                raise NotFoundError from None
            if refused.failure == "deleted":
                raise UserDeletedError from None
            raise SetupNotPendingError from None
        if not _may_resend(account.user):
            raise SetupNotPendingError
        return account

    def _add_link(self, account: LockedAccount, raw: str, now: datetime) -> None:
        self._tokens.add(
            account,
            AccountPasswordToken(
                id=uuid.uuid4(),
                user_id=account.id,
                purpose="invite",
                token_hash=hash_token(raw),
                expires_at=self._policy.expires_at(now),
                used_at=None,
                invalidated_at=None,
                created_at=now,
            ),
        )

    def _record(
        self,
        principal: Principal,
        user_id: uuid.UUID,
        action: str,
        now: datetime,
        after: dict[str, AuditValue],
        delivery: SetupMailDelivery,
    ) -> None:
        AuditRecorder(registry=self._registry, clock=lambda: now).record(
            self._db,
            AuditEntry(
                action=action,
                target_type="user",
                target_id=str(user_id),
                actor=AuditActor.user(principal.user_id, principal.role),
                after=after,
                details={"delivery": delivery},
            ),
        )

    def _hand_over(self, delivery: SetupMailDelivery, link: str) -> None:
        """After the commit, give an unsent link to the deployment's operator."""
        if delivery == "not_configured":
            self._unsent_link(MAIL_KIND, link)


def get_user_invitation_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> UserInvitationService:
    """FastAPI dependency: a ``UserInvitationService`` over the request's session.

    Takes the mail service from ``app.state.mail_service`` and ``PUBLIC_BASE_URL`` from
    ``app.state.settings``; the service itself never reads ``app.state``.
    """
    settings: Settings = request.app.state.settings
    return UserInvitationService(
        db,
        mail=request.app.state.mail_service,
        composer=PasswordSetupMailComposer(settings.public_base_url),
        policy=PasswordSetupPolicy(),
    )
