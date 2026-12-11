"""Changing the caller's Email: submitting a new one and resending its mail (D1–D4, D10).

``EmailChangeService`` owns both transactions and hands the mail to ``app.mail`` only
after the commit (backend-agent-rules B4). Submitting checks, in order, the current
password (when the account has one), the hourly count and whether the Email is in use,
then replaces the account's one pending change and commits; the count therefore comes
before "in use", so probing which Emails have accounts is limited too (system-design D3,
T1). The write transaction first re-checks the account's credentials and locks its row,
so a credential change that cancels pending changes (design 9, 15) commits either before
it, which stops the submit, or after it, which cancels the new row.

Resending rotates the token with one conditional ``UPDATE`` that also enforces the
cooldown, and counts only after that write succeeded, so a cooldown refusal or a lost
race is never counted (design decision 17); a row a credential change has cancelled is
not found, so there is nothing to rotate. When the mail cannot be queued, a second
transaction puts the pending change back as it was before this call (D4, T4).

``EmailChangePolicy`` holds the two times the specification fixes: a link lasts 30
minutes from the mail that carried it, and a resend waits 60 seconds from the last mail
(spec 01-04 Q31, Q42). They are business rules, not deployment options, so not
environment variables; the hourly limit is ``EMAIL_CHANGE_LIMIT``.
"""

import math
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Annotated, final

from fastapi import Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthenticationRequiredError, Principal
from app.core.config import Settings
from app.core.db import get_db
from app.core.tokens import hash_token, new_opaque_token
from app.mail import DispatchStatus, MailMessage, MailQueueUnavailableError, MailService
from app.modules.account.models import AccountEmailChangeRequest
from app.modules.account.repository import (
    Credentials,
    EmailChangeRequestRepository,
    EmailChangeSnapshot,
    UserRepository,
)
from app.modules.account.schemas import PendingEmailChangeData
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    may_sign_in,
    sealed_service,
)
from app.modules.account.service.email_change_limit import (
    EmailChangeLimitService,
    get_email_change_limit_service,
)
from app.modules.account.service.email_change_mail import EmailChangeMailComposer
from app.modules.account.service.errors import (
    AccountUpdateConflictError,
    EmailChangeCooldownError,
    EmailChangeNotFoundError,
    EmailChangeQueueUnavailableError,
    EmailChangeUnavailableError,
    EmailInUseError,
)
from app.modules.account.service.reauth_limit import (
    ReauthLimitService,
    get_reauth_limit_service,
)

__all__ = [
    "EmailChangePolicy",
    "EmailChangeService",
    "get_email_change_service",
    "pending_email_change",
    "require_email_change",
]


@dataclass(frozen=True)
class EmailChangePolicy:
    """The Email-change times (spec 01-04 Q31, Q42).

    Attributes:
        link_ttl: How long a verification link stays usable after its mail.
        resend_cooldown: How long a resend waits after the last mail.
    """

    link_ttl: timedelta = timedelta(minutes=30)
    resend_cooldown: timedelta = timedelta(seconds=60)

    def expires_at(self, now: datetime) -> datetime:
        """Return when a link mailed at ``now`` stops being usable."""
        return now + self.link_ttl

    def resend_wait_seconds(self, last_sent_at: datetime, now: datetime) -> int:
        """Return the whole seconds, rounded up, until a resend is allowed at ``now``.

        ``0`` from exactly ``resend_cooldown`` after ``last_sent_at`` on; never more than
        the cooldown, even when ``last_sent_at`` lies after ``now``.
        """
        remaining = (last_sent_at + self.resend_cooldown - now).total_seconds()
        cooldown = int(self.resend_cooldown.total_seconds())
        return max(0, min(cooldown, math.ceil(remaining)))


def pending_email_change(
    row: AccountEmailChangeRequest | None, policy: EmailChangePolicy, now: datetime
) -> PendingEmailChangeData | None:
    """Return what the caller may see of the pending change ``row`` at ``now``.

    Args:
        row: The account's pending change as stored, expired or not; ``None`` when there
            is none.
        policy: Gives the seconds until a resend.
        now: The platform's current time.

    Returns:
        The new Email and the seconds until a resend; ``None`` when there is no row or
        its link expires at or before ``now``. The token, its hash and the expiry are
        never part of it.
    """
    if row is None or row.expires_at <= now:
        return None
    return PendingEmailChangeData(
        email=row.pending_email,
        resend_available_in_seconds=policy.resend_wait_seconds(row.last_sent_at, now),
    )


@dataclass(frozen=True)
class _Written:
    """What one write left behind: the token it mailed and the row it replaced."""

    raw_token: str
    previous: EmailChangeSnapshot | None


@final
@sealed_service
class EmailChangeService:
    """Submits a new Email for the caller and resends its mail; owns both transactions.

    Args:
        db: The request's session; committed here, never by the repositories.
        policy: The link lifetime and the resend cooldown.
        reauth: Checks the current password under the per-session attempt limit.
        limit: Counts the account's Email changes, five per hour.
        composer: Builds the mail and its link; ``None`` when ``PUBLIC_BASE_URL`` is
            unset, which refuses both operations before anything happens.
        mail: The mail entry; ``enqueue`` is called only after the commit.
        users: Reads the account and looks the new Email up; over ``db`` when omitted.
        requests: Stores the pending change; over ``db`` when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        policy: EmailChangePolicy,
        reauth: ReauthLimitService,
        limit: EmailChangeLimitService,
        composer: EmailChangeMailComposer | None,
        mail: MailService,
        users: UserRepository | None = None,
        requests: EmailChangeRequestRepository | None = None,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._policy = policy
        self._reauth = reauth
        self._limit = limit
        self._composer = composer
        self._mail = mail
        self._users = users or UserRepository(db)
        self._requests = requests or EmailChangeRequestRepository(db)
        self._gate = AccountWriteGate(db, pause=pause)

    async def submit(
        self,
        principal: Principal,
        new_email: str,
        current_password: str | None,
        now: datetime,
    ) -> PendingEmailChangeData:
        """Make ``new_email`` the caller's pending change and mail its link there.

        Args:
            principal: The caller; the account, and the session the password count uses.
            new_email: The new Email, already normalised by ``NormalizedEmail``.
            current_password: Checked only when the account has a local password.
            now: The current time; injected so tests never wait.

        Returns:
            The new Email and 60, the seconds until a resend is allowed.

        Side effects:
            Counts one Email change once the password check passed, in-use answers
            included. Commits the replaced pending change, then queues one mail to
            ``new_email``; if the queue refuses it or reports no mail service, a second
            transaction puts the previous pending change back (or removes the new one).

        Raises:
            EmailChangeUnavailableError: No composer (``PUBLIC_BASE_URL`` unset), before
                anything happens; or the queue reported no mail service.
            AuthenticationRequiredError: The account vanished, was deactivated or was
                deleted after authorization.
            ReauthLimitedError: This session has used up its current-password attempts.
            CurrentPasswordInvalidError: The account has a local password and the current
                one is missing or wrong.
            EmailChangeLimitedError: The account already changed five times this hour.
            EmailInUseError: ``new_email`` is the caller's own or an account's Email.
            AccountUpdateConflictError: The account's credentials changed after they were
                read, it was deactivated or deleted since, or two simultaneous submits
                collided twice; nothing is written.
            EmailChangeQueueUnavailableError: The mail could not be queued.
        """
        composer = self._require_composer()
        user = await self._users.get_by_id(principal.user_id, fresh=True)
        if user is None or not may_sign_in(user):
            raise AuthenticationRequiredError
        user_id, name, hashed = user.id, user.name, user.hashed_password
        credentials = Credentials.of(user)
        if hashed is not None:
            await self._reauth.verify_current_password(principal, hashed, current_password)
        await self._limit.admit(user_id)
        if new_email == user.email or await self._users.get_by_email(new_email) is not None:
            raise EmailInUseError
        written = await self._replace(user_id, credentials, new_email, now)
        message = composer.verification(new_email, name, composer.link_for(written.raw_token))
        await self._send(user_id, hash_token(written.raw_token), written.previous, message)
        return self._pending(new_email, now)

    async def resend(self, principal: Principal, now: datetime) -> PendingEmailChangeData:
        """Mail a new link for the caller's pending change; the previous link stops working.

        Args:
            principal: The caller.
            now: The current time; injected so tests never wait.

        Returns:
            The pending Email and 60.

        Side effects:
            Rotates the token and both times with one conditional ``UPDATE``, counts one
            Email change only after that succeeded, commits and queues one mail. A
            refused count rolls the rotation back; a failed queue puts the previous link
            and times back in a second transaction.

        Raises:
            EmailChangeUnavailableError: No composer, before anything happens; or the
                queue reported no mail service.
            EmailChangeNotFoundError: No pending change, or it has expired.
            EmailChangeCooldownError: The last mail went out under 60 seconds ago, or a
                concurrent resend or submit wrote first.
            AuthenticationRequiredError: The account vanished, was deactivated or was
                deleted after authorization.
            EmailChangeLimitedError: The account already changed five times this hour.
            EmailChangeQueueUnavailableError: The mail could not be queued.
        """
        composer = self._require_composer()
        user_id = principal.user_id
        row = await self._requests.get_for_user(user_id)
        row = self._resendable(row, now)
        previous = EmailChangeSnapshot.of(row)
        user = await self._users.get_by_id(user_id, fresh=True)
        if user is None or not may_sign_in(user):
            raise AuthenticationRequiredError
        name = user.name
        raw_token = new_opaque_token()
        new_hash = hash_token(raw_token)
        try:
            try:
                account = await self._gate.enter(user_id, AccountRequirement(state="may_sign_in"))
            except AccountGateRefused:
                raise AuthenticationRequiredError from None
            rotated = await self._requests.rotate_if_cooled(
                account,
                previous.token_hash,
                new_hash,
                self._policy.expires_at(now),
                now,
                now - self._policy.resend_cooldown,
            )
            if not rotated:
                await self._db.rollback()
                self._resendable(await self._requests.get_for_user(user_id), now)
                raise EmailChangeCooldownError
            await self._limit.admit(user_id)
            await self._db.commit()
        except BaseException:
            await self._db.rollback()
            raise
        message = composer.verification(previous.pending_email, name, composer.link_for(raw_token))
        await self._send(user_id, new_hash, previous, message)
        return self._pending(previous.pending_email, now)

    def _require_composer(self) -> EmailChangeMailComposer:
        if self._composer is None:
            raise EmailChangeUnavailableError
        return self._composer

    def _resendable(
        self, row: AccountEmailChangeRequest | None, now: datetime
    ) -> AccountEmailChangeRequest:
        """Return ``row`` if it can be resent at ``now``; raise ``404`` or the cooldown."""
        if row is None or row.expires_at <= now:
            raise EmailChangeNotFoundError
        if self._policy.resend_wait_seconds(row.last_sent_at, now) > 0:
            raise EmailChangeCooldownError
        return row

    async def _replace(
        self, user_id: uuid.UUID, credentials: Credentials, new_email: str, now: datetime
    ) -> _Written:
        """Run ``_write``, rolling back on any error; redo once when an insert collides."""
        for _ in range(2):
            try:
                return await self._write(user_id, credentials, new_email, now)
            except IntegrityError:
                await self._db.rollback()
                continue
            except BaseException:
                await self._db.rollback()
                raise
        raise AccountUpdateConflictError

    async def _write(
        self, user_id: uuid.UUID, credentials: Credentials, new_email: str, now: datetime
    ) -> _Written:
        """Enter the gate with the credentials read, replace the change, commit.

        The ``users`` row is locked before the pending change, as in every credential
        change that cancels it. Each attempt enters the gate again.

        Raises:
            AccountUpdateConflictError: The credentials are no longer ``credentials``, or
                the account may no longer sign in.
            IntegrityError: A concurrent submit inserted the account's row first.
        """
        requirement = AccountRequirement(state="may_sign_in", credentials=credentials)
        try:
            account = await self._gate.enter(user_id, requirement)
        except AccountGateRefused:
            raise AccountUpdateConflictError from None
        current = await self._requests.get_for_user(user_id)
        previous = None if current is None else EmailChangeSnapshot.of(current)
        raw_token = new_opaque_token()
        row = AccountEmailChangeRequest(
            user_id=user_id,
            pending_email=new_email,
            token_hash=hash_token(raw_token),
            expires_at=self._policy.expires_at(now),
            last_sent_at=now,
        )
        await self._requests.replace(account, row)
        await self._db.commit()
        return _Written(raw_token=raw_token, previous=previous)

    async def _send(
        self,
        user_id: uuid.UUID,
        current_hash: str,
        previous: EmailChangeSnapshot | None,
        message: MailMessage,
    ) -> None:
        """Queue ``message``; if that fails, put the previous change back and raise.

        Raises:
            EmailChangeQueueUnavailableError: The queue could not take the mail.
            EmailChangeUnavailableError: The queue reported no mail service.
        """
        try:
            dispatch = await self._mail.enqueue(message)
        except MailQueueUnavailableError:
            await self._restore(user_id, current_hash, previous)
            raise EmailChangeQueueUnavailableError from None
        if dispatch.status is not DispatchStatus.QUEUED:
            await self._restore(user_id, current_hash, previous)
            raise EmailChangeUnavailableError

    async def _restore(
        self, user_id: uuid.UUID, current_hash: str, previous: EmailChangeSnapshot | None
    ) -> None:
        try:
            try:
                account = await self._gate.enter(user_id, AccountRequirement(state="exists"))
            except AccountGateRefused:
                # No account, so nothing to put back; the caller raises its own error.
                await self._db.rollback()
                return
            await self._requests.restore(account, current_hash, previous)
            await self._db.commit()
        except BaseException:
            await self._db.rollback()
            raise

    def _pending(self, email: str, now: datetime) -> PendingEmailChangeData:
        return PendingEmailChangeData(
            email=email, resend_available_in_seconds=self._policy.resend_wait_seconds(now, now)
        )


def require_email_change(request: Request) -> None:
    """FastAPI dependency: refuse the request when no mail service is configured.

    Mounted in the route's ``dependencies`` after the permission check, so it runs
    before the body is validated: a parseable body gets ``409`` whatever it holds, while
    a body that is not JSON at all fails earlier with ``422``.

    Raises:
        EmailChangeUnavailableError: ``RESEND_API_KEY`` and ``MAIL_FROM`` are not both
            set.
    """
    settings: Settings = request.app.state.settings
    if not settings.mail_configured():
        raise EmailChangeUnavailableError


def get_email_change_service(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    reauth: Annotated[ReauthLimitService, Depends(get_reauth_limit_service)],
    limit: Annotated[EmailChangeLimitService, Depends(get_email_change_limit_service)],
) -> EmailChangeService:
    """FastAPI dependency: an ``EmailChangeService`` over the request's session.

    Takes the mail service from ``app.state.mail_service`` and ``PUBLIC_BASE_URL`` from
    ``app.state.settings``. With ``PUBLIC_BASE_URL`` unset there is no composer and both
    operations refuse with ``409``; settings require it whenever mail is configured, so
    that only fails closed.
    """
    settings: Settings = request.app.state.settings
    base_url = settings.public_base_url
    return EmailChangeService(
        db,
        policy=EmailChangePolicy(),
        reauth=reauth,
        limit=limit,
        composer=None if base_url is None else EmailChangeMailComposer(base_url),
        mail=request.app.state.mail_service,
    )
