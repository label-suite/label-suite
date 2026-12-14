"""Changing the linked Google account from the profile (spec ``google-account-link``).

Starting checks, in this order, that Google is configured, that the account is linked
and has a local password (neither spends an attempt), and the current password under
the per-session attempt limit; only then is a ``change`` flow bound to this account and
session issued (system-design D1). A change is only open to an account with a local
password, so the account always keeps one way to sign in.

Finishing verifies that the flow is this session's change flow before Google is
contacted and exchanges the code outside the transaction. Then, in one transaction, it
re-reads the account, refuses the Google account already linked (``409``, nothing
written) or one linked to another account, enters the account write gate with the
credentials it read (issue #1017), rewrites the link, keeps the local password, raises the
credential version, cancels the pending Email change, ends every session and writes one
``user.google_changed`` record. One-time password links stay usable. Every refusal is
the same ``GoogleChangeFailedError``; a write race is the retryable ``409``.

``notify`` runs after the response is sent and queues one notice to the account's
sign-in Email through the existing ``send_mail`` task (system-design D6); it never
touches the request's session, and a notice the queue refuses is logged, not resent.
"""

import logging
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, final

from fastapi import Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditRecorder
from app.core.audit_registry import AUDIT_REGISTRY, AuditRegistry
from app.core.auth import AuthenticationRequiredError, Principal
from app.core.db import get_db, is_write_conflict
from app.mail import MailQueueUnavailableError, MailService
from app.modules.account.models import User
from app.modules.account.repository import Credentials, EmailChangeRequestRepository, UserRepository
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    may_sign_in,
    sealed_service,
)
from app.modules.account.service.errors import (
    AccountUpdateConflictError,
    GoogleAccountUnchangedError,
    GoogleChangeFailedError,
    GoogleFlowInvalidError,
    GoogleUnavailableError,
)
from app.modules.account.service.google_audit import GOOGLE_CHANGED_ACTION, google_link_entry
from app.modules.account.service.google_change_mail import MAIL_KIND, GoogleChangeMailComposer
from app.modules.account.service.google_flow import (
    GoogleAuthorization,
    GoogleFlowBinding,
    GoogleFlowResult,
    GoogleOidcFlow,
    get_google_oidc_flow,
)
from app.modules.account.service.reauth_limit import (
    ReauthLimitService,
    get_reauth_limit_service,
)
from app.modules.account.service.session import (
    SessionRevocation,
    SessionService,
    get_session_service,
)

__all__ = [
    "GoogleAccountChangeService",
    "GoogleChangeNotice",
    "get_google_account_change_service",
]

_log = logging.getLogger(__name__)


@dataclass(frozen=True)
class GoogleChangeNotice:
    """The notice a finished change mails after the commit.

    Attributes:
        to: The account's sign-in Email, never a Google Email.
        new_google_email: The new Google account's Email (``recorded_email``).
        changed_at: When the change was committed.
    """

    to: str
    new_google_email: str
    changed_at: datetime


@final
@sealed_service
class GoogleAccountChangeService:
    """Starts and finishes changing the caller's linked Google account; owns the transaction.

    Args:
        db: The request's session.
        flow: The Google flow, used with the intent ``change``.
        sessions: Ends every session of the account in the same transaction.
        reauth: Checks the current password under the per-session attempt limit.
        composer: Builds the notice of a finished change.
        mail: Queues the notice; ``NOT_CONFIGURED`` deployments queue nothing.
        users: Reads and locks the account; over ``db`` when omitted.
        email_changes: Cancels the pending Email change; over ``db`` when omitted.
        registry: The audit registry the change's record is checked against.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        flow: GoogleOidcFlow,
        sessions: SessionRevocation,
        reauth: ReauthLimitService,
        composer: GoogleChangeMailComposer,
        mail: MailService,
        users: UserRepository | None = None,
        email_changes: EmailChangeRequestRepository | None = None,
        registry: AuditRegistry = AUDIT_REGISTRY,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._flow = flow
        self._sessions = sessions
        self._reauth = reauth
        self._composer = composer
        self._mail = mail
        self._users = users or UserRepository(db)
        self._email_changes = email_changes or EmailChangeRequestRepository(db)
        self._registry = registry

    async def begin(self, principal: Principal, current_password: str) -> GoogleAuthorization:
        """Issue a change flow bound to the caller's account and session.

        Args:
            principal: The caller.
            current_password: The current password as typed.

        Raises:
            GoogleUnavailableError: This deployment has no Google sign-in.
            AuthenticationRequiredError: The account vanished after authorization.
            GoogleChangeFailedError: The account has no Google link or no local
                password; no attempt is spent.
            ReauthLimitedError: This session has used up its current-password attempts.
            CurrentPasswordInvalidError: The current password is wrong.
        """
        if not self._flow.enabled:
            raise GoogleUnavailableError
        user = await self._users.get_by_id(principal.user_id)
        if user is None:
            raise AuthenticationRequiredError
        if user.google_subject is None or user.hashed_password is None:
            raise GoogleChangeFailedError
        await self._reauth.verify_current_password(
            principal, user.hashed_password, current_password
        )
        binding = GoogleFlowBinding(user_id=user.id, session_id=principal.session_id)
        return await self._flow.begin("change", binding)

    async def complete(
        self,
        principal: Principal,
        code: str,
        state: str,
        flow_cookie: str | None,
        now: datetime,
    ) -> GoogleChangeNotice:
        """Link the caller to the Google account of a finished flow and end every session.

        Args:
            principal: The caller; the flow must be bound to this account and session.
            code: Google's authorisation code.
            state: The ``state`` Google echoed.
            flow_cookie: The ``__Host-ls_oidc`` value, or ``None``.
            now: When the sessions end, the record is dated and the notice says.

        Returns:
            What to mail once the response is sent (``notify``).

        Side effects:
            Two calls to Google before the transaction, only for this session's change
            flow; on success commits the new link, the raised credential version, the
            cancelled pending Email change, the ended sessions and one
            ``user.google_changed`` record together, otherwise rolls back.

        Raises:
            GoogleChangeFailedError: For every reason the change does not happen,
                including an account that can no longer sign in, has no link or no
                local password, and a Google account linked to another account.
            GoogleAccountUnchangedError: Google verified the account already linked.
            AccountUpdateConflictError: The account changed, or was deactivated or
                deleted, between the read and the lock.
        """
        binding = GoogleFlowBinding(user_id=principal.user_id, session_id=principal.session_id)
        try:
            result = await self._flow.identify(code, state, flow_cookie, "change", binding=binding)
        except (GoogleFlowInvalidError, GoogleUnavailableError):
            raise GoogleChangeFailedError from None
        try:
            notice = await self._change(principal, result, now)
            await self._db.commit()
        except BaseException as exc:
            await self._db.rollback()
            if is_write_conflict(exc):
                raise AccountUpdateConflictError from None
            if isinstance(exc, IntegrityError) and await self._taken_elsewhere(
                result.identity.subject, principal
            ):
                raise GoogleChangeFailedError from None
            raise
        return notice

    async def notify(self, notice: GoogleChangeNotice) -> None:
        """Queue the notice of a finished change once; run after the response is sent.

        Uses only the composer and the mail entry, never the request's database session,
        and raises nothing for a refused queue: the change already stands.

        Args:
            notice: What ``complete`` returned.

        Side effects:
            One ``MailService.enqueue``; nothing is queued when no mail service is
            configured. When the queue refuses the mail one warning without the
            recipient is logged and the notice is not resent (spec 01-04 Q59).
        """
        message = self._composer.notice(notice.to, notice.new_google_email, notice.changed_at)
        try:
            await self._mail.enqueue(message)
        except MailQueueUnavailableError:
            _log.warning("kind=%s outcome=queue_unavailable", MAIL_KIND)

    async def _change(
        self, principal: Principal, result: GoogleFlowResult, now: datetime
    ) -> GoogleChangeNotice:
        """Check, lock and write the change in the open transaction; commit nothing."""
        subject = result.identity.subject
        user = await self._users.get_by_id(principal.user_id, fresh=True)
        if user is None or not _may_change(user):
            raise GoogleChangeFailedError
        if user.google_subject == subject:
            raise GoogleAccountUnchangedError
        if await self._users.get_by_google_subject(subject) is not None:
            raise GoogleChangeFailedError
        requirement = AccountRequirement(state="may_sign_in", credentials=Credentials.of(user))
        try:
            account = await self._gate.enter(user.id, requirement)
        except AccountGateRefused:
            raise AccountUpdateConflictError from None
        previous = account.user.google_email
        await self._users.change_google(account, subject, result.display_email)
        await self._email_changes.delete_for_user(account)
        await self._sessions.revoke_all(account, now)
        entry = google_link_entry(
            GOOGLE_CHANGED_ACTION, account.id, principal.role, previous, result.recorded_email
        )
        AuditRecorder(registry=self._registry, clock=lambda: now).record(self._db, entry)
        return GoogleChangeNotice(
            to=account.user.email, new_google_email=result.recorded_email, changed_at=now
        )

    async def _taken_elsewhere(self, subject: str, principal: Principal) -> bool:
        """After a rollback, tell whether another account now holds ``subject``.

        An ``IntegrityError`` while changing is the unique Google link only when another
        transaction committed the same ``sub`` first; any other one stays a fault.
        """
        try:
            holder = await UserRepository(self._db).get_by_google_subject(subject)
            return holder is not None and holder.id != principal.user_id
        finally:
            await self._db.rollback()


def _may_change(user: User) -> bool:
    """Return whether ``user`` may change its Google link: signs in, linked, has a password."""
    return (
        may_sign_in(user) and user.google_subject is not None and user.hashed_password is not None
    )


def get_google_account_change_service(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    flow: Annotated[GoogleOidcFlow, Depends(get_google_oidc_flow)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
    reauth: Annotated[ReauthLimitService, Depends(get_reauth_limit_service)],
) -> GoogleAccountChangeService:
    """FastAPI dependency: a ``GoogleAccountChangeService`` over the request's session.

    Takes the mail service from ``app.state.mail_service``; the service itself never
    reads ``app.state``.
    """
    return GoogleAccountChangeService(
        db,
        flow=flow,
        sessions=sessions,
        reauth=reauth,
        composer=GoogleChangeMailComposer(),
        mail=request.app.state.mail_service,
    )
