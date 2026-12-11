"""Google sign-in: start the flow and complete it (spec ``account-login``, ADR-004 D5).

Google only signs in to, or links, an existing account; it never creates one. The flow
cookie, its expiry and the exchange with Google belong to ``GoogleOidcFlow``, shared with
linking from the profile; this service always uses it with the intent ``login``, so a
link or change flow's cookie never signs anyone in. The exchange with Google happens
before the transaction opens; a failure there opens none. Linking on sign-in writes one
``user.google_linked`` audit record in the sign-in's transaction.
"""

from datetime import datetime
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditRecorder
from app.core.audit_registry import AUDIT_REGISTRY, AuditRegistry
from app.core.db import get_db
from app.core.email_identity import EmailTooLongError, normalize_email
from app.modules.account.models import User
from app.modules.account.repository import EmailChangeRequestRepository, UserRepository
from app.modules.account.service.account_gate import may_sign_in
from app.modules.account.service.errors import GoogleLoginRejectedError
from app.modules.account.service.google_audit import GOOGLE_LINKED_ACTION, google_link_entry
from app.modules.account.service.google_flow import (
    GoogleAuthorization,
    GoogleOidcFlow,
    get_google_oidc_flow,
)
from app.modules.account.service.session import (
    IssuedSession,
    SessionService,
    SourceInfo,
    get_session_service,
    lock_for_sign_in,
)
from app.oidc.google import GoogleIdentity

__all__ = ["GoogleAuthorization", "GoogleLoginService", "get_google_login_service"]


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
    """

    def __init__(
        self,
        db: AsyncSession,
        sessions: SessionService,
        flow: GoogleOidcFlow,
        *,
        email_changes: EmailChangeRequestRepository | None = None,
        users: UserRepository | None = None,
        registry: AuditRegistry = AUDIT_REGISTRY,
    ) -> None:
        self._db = db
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
            user, linked = await self._account_for(result.identity, now)
            if user.google_email != result.display_email:
                user.google_email = result.display_email
            issued = await self._sessions.start_by_user_id(user, source, now)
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

    async def _account_for(self, identity: GoogleIdentity, now: datetime) -> tuple[User, bool]:
        """Find, lock and re-read the account this Google identity signs in to.

        Every write of the sign-in comes after the lock, so a deactivation or deletion
        committed after the first read refuses the sign-in instead of writing over it.

        Returns:
            The locked account, and whether it was linked to Google just now.
        """
        linked = await self._users.get_by_google_subject(identity.subject)
        if linked is not None:
            if not may_sign_in(linked):
                raise GoogleLoginRejectedError
            locked = await lock_for_sign_in(self._users, linked)
            if locked is None or locked.google_subject != identity.subject:
                raise GoogleLoginRejectedError
            return locked, False
        if not identity.email_verified:
            raise GoogleLoginRejectedError
        try:
            normalized = normalize_email(identity.email)
        except EmailTooLongError:
            raise GoogleLoginRejectedError from None
        found = await self._users.get_by_email(normalized)
        if found is None or not may_sign_in(found) or found.google_subject is not None:
            raise GoogleLoginRejectedError
        user = await lock_for_sign_in(self._users, found)
        if user is None or user.email != normalized:
            raise GoogleLoginRejectedError
        user.google_subject = identity.subject
        user.hashed_password = None
        user.credential_version += 1
        await self._email_changes.delete_for_user_by_user_id(user.id)
        await self._sessions.revoke_all_by_user_id(user.id, now)
        return user, True


def get_google_login_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
    flow: Annotated[GoogleOidcFlow, Depends(get_google_oidc_flow)],
) -> GoogleLoginService:
    """FastAPI dependency: a ``GoogleLoginService`` over the request's session."""
    return GoogleLoginService(db, sessions, flow)
