"""Google sign-in: start the flow and complete it (spec ``account-login``, ADR-004 D5).

Google only signs in to, or links, an existing account; it never creates one. The flow
cookie, its expiry and the exchange with Google belong to ``GoogleOidcFlow``, shared with
linking from the profile; this service always uses it with the intent ``login``, so a
link or change flow's cookie never signs anyone in. The exchange with Google happens
before the transaction opens; a failure there opens none. Linking on sign-in writes one
``user.google_linked`` audit record in the sign-in's transaction.
"""

from datetime import datetime
from typing import Annotated, final

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditRecorder
from app.core.audit_registry import AUDIT_REGISTRY, AuditRegistry
from app.core.db import get_db
from app.core.email_identity import EmailTooLongError, normalize_email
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
from app.modules.account.service.errors import GoogleLoginRejectedError
from app.modules.account.service.google_audit import GOOGLE_LINKED_ACTION, google_link_entry
from app.modules.account.service.google_flow import (
    GoogleAuthorization,
    GoogleOidcFlow,
    get_google_oidc_flow,
)
from app.modules.account.service.session import (
    GoogleSignInSessions,
    IssuedSession,
    SessionService,
    SourceInfo,
    get_session_service,
)
from app.oidc.google import GoogleIdentity

__all__ = ["GoogleAuthorization", "GoogleLoginService", "get_google_login_service"]


@final
@sealed_service
class GoogleLoginService:
    """Starts and completes Google sign-in; owns the completion transaction.

    Args:
        db: The request's session.
        sessions: Starts the session and revokes the old ones on linking.
        flow: The Google flow, used with the intent ``login``.
        email_changes: Cancels the pending Email change of an account linked on
            sign-in; over ``db`` when omitted.
        users: Finds and locks the account; over ``db`` when omitted.
        registry: The audit registry a link's record is checked against.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        sessions: GoogleSignInSessions,
        flow: GoogleOidcFlow,
        *,
        email_changes: EmailChangeRequestRepository | None = None,
        users: UserRepository | None = None,
        registry: AuditRegistry = AUDIT_REGISTRY,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._registry = registry
        self._users = users or UserRepository(db)
        self._sessions = sessions
        self._flow = flow
        self._email_changes = email_changes or EmailChangeRequestRepository(db)

    async def begin(self) -> GoogleAuthorization:
        """Create a fresh sign-in flow and Google's authorisation URL for it.

        Raises:
            GoogleUnavailableError: This deployment has no Google sign-in.
        """
        return await self._flow.begin("login")

    async def complete(
        self, code: str, state: str, flow_cookie: str | None, source: SourceInfo, now: datetime
    ) -> IssuedSession:
        """Finish Google sign-in and start a session on this device.

        An account already linked to this Google account wins, whatever its Email. With
        none, a Google-verified Email that matches an active, never-anonymised account
        with no Google link links it in the same transaction: the Google ``sub`` is
        stored, the local password removed, the credential version raised, the pending
        Email change cancelled, every existing session ended (ADR-004 D5) and one
        ``user.google_linked`` record written, its actor the account with the role of
        the locked row. Nothing tells the user it happened; signing in to an account
        already linked cancels and records nothing. Either
        way the account's ``google_email`` becomes the Email Google reports now
        (normalised, ``None`` beyond 254 characters); an unchanged value is not written.

        Side effects:
            Two calls to Google before the transaction; on success, commits the link and
            its audit record (if any) and the new session.

        Raises:
            GoogleUnavailableError: This deployment has no Google sign-in.
            GoogleFlowInvalidError: The flow cookie is missing, forged, expired or was
                issued for a link or a change, the ``state`` differs, or Google's answer does not
                verify.
            GoogleLoginRejectedError: No account may sign in with this Google account,
                including one deactivated or deleted after it was found; one error for
                every reason. The transaction is rolled back.
        """
        result = await self._flow.identify(code, state, flow_cookie, "login")
        try:
            account, linked = await self._account_for(result.identity, now)
            user = account.user
            if user.google_email != result.display_email:
                await self._users.set_google_email(account, result.display_email)
            issued = await self._sessions.start(account, source, now)
            if linked:
                entry = google_link_entry(
                    GOOGLE_LINKED_ACTION, user.id, user.role, None, result.recorded_email
                )
                AuditRecorder(registry=self._registry, clock=lambda: now).record(self._db, entry)
            await self._db.commit()
        except BaseException:
            await self._db.rollback()
            raise
        return issued

    async def _account_for(
        self, identity: GoogleIdentity, now: datetime
    ) -> tuple[LockedAccount, bool]:
        """Find the account this Google identity signs in to and enter the gate for it.

        Every write of the sign-in comes after the gate, so a deactivation, deletion or
        credential change committed after the first read refuses the sign-in instead of
        writing over it.

        Returns:
            The locked account, and whether it was linked to Google just now.
        """
        linked = await self._users.get_by_google_subject(identity.subject)
        if linked is not None:
            if not may_sign_in(linked):
                raise GoogleLoginRejectedError
            account = await self._enter(linked)
            if account.user.google_subject != identity.subject:
                raise GoogleLoginRejectedError
            return account, False
        if not identity.email_verified:
            raise GoogleLoginRejectedError
        try:
            normalized = normalize_email(identity.email)
        except EmailTooLongError:
            raise GoogleLoginRejectedError from None
        found = await self._users.get_by_email(normalized)
        if found is None or not may_sign_in(found) or found.google_subject is not None:
            raise GoogleLoginRejectedError
        account = await self._enter(found, email=normalized)
        await self._users.link_google(account, identity.subject, account.user.google_email)
        await self._email_changes.delete_for_user(account)
        await self._sessions.revoke_all(account, now)
        return account, True

    async def _enter(self, user: User, *, email: str | None = None) -> LockedAccount:
        """Enter the gate for ``user`` with the credentials read; refuse when it fails."""
        requirement = AccountRequirement(
            state="may_sign_in", credentials=Credentials.of(user), email=email
        )
        try:
            return await self._gate.enter(user.id, requirement)
        except AccountGateRefused:
            raise GoogleLoginRejectedError from None


def get_google_login_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
    flow: Annotated[GoogleOidcFlow, Depends(get_google_oidc_flow)],
) -> GoogleLoginService:
    """FastAPI dependency: a ``GoogleLoginService`` over the request's session."""
    return GoogleLoginService(db, sessions, flow)
