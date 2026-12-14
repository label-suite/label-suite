"""Linking a Google account from the profile (spec ``google-account-link``, system-design D2).

Starting checks, in this order, that Google is configured, that the account is not
linked yet and, when it has a local password, the current password under the
per-session attempt limit; only then is a flow bound to this account and session issued
(D11). The first two never spend an attempt. Finishing verifies that the flow is this
session's link flow before Google is contacted, exchanges the code outside the
transaction (D4), then in one transaction links the account with a conditional
``UPDATE``, clears the local password, raises the credential version, cancels the
pending Email change, ends every session and writes one ``user.google_linked`` audit
record. One-time password links stay usable (01-04-S88). Every failure is the same
``GoogleLinkFailedError`` and writes no record; only a write race is the retryable
``409`` (D12).
"""

from datetime import datetime
from typing import Annotated, final

from fastapi import Depends
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditRecorder
from app.core.audit_registry import AUDIT_REGISTRY, AuditRegistry
from app.core.auth import AuthenticationRequiredError, Principal
from app.core.db import get_db
from app.modules.account.models import User
from app.modules.account.repository import (
    Credentials,
    EmailChangeRequestRepository,
    LockedAccount,
    UserRepository,
)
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
    GoogleFlowInvalidError,
    GoogleLinkFailedError,
    GoogleUnavailableError,
)
from app.modules.account.service.google_audit import GOOGLE_LINKED_ACTION, google_link_entry
from app.modules.account.service.google_flow import (
    GoogleAuthorization,
    GoogleFlowBinding,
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

__all__ = ["GoogleLinkService", "get_google_link_service"]


@final
@sealed_service
class GoogleLinkService:
    """Starts and finishes linking the caller's account to Google; owns the transaction.

    Args:
        db: The request's session.
        flow: The Google flow, used with the intent ``link``.
        sessions: Ends every session of the account in the same transaction.
        reauth: Checks the current password under the per-session attempt limit.
        users: Reads and conditionally links the account; over ``db`` when omitted.
        email_changes: Cancels the pending Email change; over ``db`` when omitted.
        registry: The audit registry the link's record is checked against.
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
        users: UserRepository | None = None,
        email_changes: EmailChangeRequestRepository | None = None,
        registry: AuditRegistry = AUDIT_REGISTRY,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._registry = registry
        self._flow = flow
        self._sessions = sessions
        self._reauth = reauth
        self._users = users or UserRepository(db)
        self._email_changes = email_changes or EmailChangeRequestRepository(db)

    async def begin(
        self, principal: Principal, current_password: str | None
    ) -> GoogleAuthorization:
        """Issue a link flow bound to the caller's account and session.

        Args:
            principal: The caller.
            current_password: Checked only when the account has a local password.

        Raises:
            GoogleUnavailableError: This deployment has no Google sign-in.
            AuthenticationRequiredError: The account vanished after authorization.
            GoogleLinkFailedError: The account is already linked.
            ReauthLimitedError: This session has used up its current-password attempts.
            CurrentPasswordInvalidError: The current password is missing or wrong.
        """
        if not self._flow.enabled:
            raise GoogleUnavailableError
        user = await self._users.get_by_id(principal.user_id)
        if user is None:
            raise AuthenticationRequiredError
        if user.google_subject is not None:
            raise GoogleLinkFailedError
        if user.hashed_password is not None:
            await self._reauth.verify_current_password(
                principal, user.hashed_password, current_password
            )
        binding = GoogleFlowBinding(user_id=user.id, session_id=principal.session_id)
        return await self._flow.begin("link", binding)

    async def complete(
        self,
        principal: Principal,
        code: str,
        state: str,
        flow_cookie: str | None,
        now: datetime,
    ) -> None:
        """Link the Google account of a finished flow to the caller and end every session.

        Args:
            principal: The caller; the flow must be bound to this account and session.
            code: Google's authorisation code.
            state: The ``state`` Google echoed.
            flow_cookie: The ``__Host-ls_oidc`` value, or ``None``.
            now: When the sessions end and the audit record is dated.

        Side effects:
            Two calls to Google before the transaction, only for this session's link
            flow; on success commits the link, the cleared password, the raised
            credential version, the cancelled pending Email change, the ended sessions
            and one ``user.google_linked`` record together, otherwise rolls back.

        Raises:
            GoogleLinkFailedError: For every reason the link does not happen, including
                an account deactivated or deleted after authorization.
            AccountUpdateConflictError: The account changed, or was deactivated or
                deleted, between the read and the account write gate.
        """
        binding = GoogleFlowBinding(user_id=principal.user_id, session_id=principal.session_id)
        try:
            result = await self._flow.identify(code, state, flow_cookie, "link", binding=binding)
        except (GoogleFlowInvalidError, GoogleUnavailableError):
            raise GoogleLinkFailedError from None
        subject = result.identity.subject
        try:
            if await self._users.get_by_google_subject(subject) is not None:
                raise GoogleLinkFailedError
            user = await self._users.get_by_id(principal.user_id, fresh=True)
            if user is None or not may_sign_in(user) or user.google_subject is not None:
                raise GoogleLinkFailedError
            account = await self._enter(user)
            await self._users.link_google(account, subject, result.display_email)
            await self._email_changes.delete_for_user(account)
            await self._sessions.revoke_all(account, now)
            entry = google_link_entry(
                GOOGLE_LINKED_ACTION, user.id, principal.role, None, result.recorded_email
            )
            AuditRecorder(registry=self._registry, clock=lambda: now).record(self._db, entry)
            await self._db.commit()
        except IntegrityError:
            await self._db.rollback()
            raise GoogleLinkFailedError from None
        except BaseException:
            await self._db.rollback()
            raise

    async def _enter(self, user: User) -> LockedAccount:
        """Enter the gate with the credentials read; a refusal is a write conflict."""
        requirement = AccountRequirement(state="may_sign_in", credentials=Credentials.of(user))
        try:
            return await self._gate.enter(user.id, requirement)
        except AccountGateRefused:
            raise AccountUpdateConflictError from None


def get_google_link_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    flow: Annotated[GoogleOidcFlow, Depends(get_google_oidc_flow)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
    reauth: Annotated[ReauthLimitService, Depends(get_reauth_limit_service)],
) -> GoogleLinkService:
    """FastAPI dependency: a ``GoogleLinkService`` over the request's session."""
    return GoogleLinkService(db, flow=flow, sessions=sessions, reauth=reauth)
