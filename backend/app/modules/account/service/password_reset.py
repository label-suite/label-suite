"""Requesting a password reset (spec ``password-reset``; system-design §申請重設).

``PasswordResetService.request`` owns the request transaction and never queues mail:
whether or not the Email has an account that may sign in, it purges old request rows,
looks the Email up, counts the hour's requests, adds one request row and commits; only
an account that may sign in also gets its open links invalidated and a new reset link
(system-design §防止從回應或時間推知帳號是否存在). The router hands the returned
``PendingResetMail`` (or ``None``) to FastAPI ``BackgroundTasks``, so ``deliver`` publishes
the mail only after the response has been sent and the response bytes and request work
never depend on the account (design D3). The values the specification fixes live in
``PasswordResetPolicy``.
"""

import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Annotated, final

from fastapi import Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.db import get_db
from app.core.email_identity import EmailTooLongError, normalize_email
from app.core.tokens import hash_token, new_opaque_token
from app.mail import DispatchStatus, MailQueueUnavailableError, MailService, record_unsent_link
from app.modules.account.models import AccountPasswordResetRequest, AccountPasswordToken
from app.modules.account.repository import (
    LockedAccount,
    PasswordResetRequestRepository,
    PasswordTokenRepository,
    UserRepository,
)
from app.modules.account.schemas import PasswordResetAcceptedData
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    may_sign_in,
    sealed_service,
)
from app.modules.account.service.password_reset_mail import MAIL_KIND, PasswordResetMailComposer

__all__ = [
    "PasswordResetPolicy",
    "PasswordResetService",
    "PendingResetMail",
    "ResetRequestOutcome",
    "get_password_reset_service",
]

_log = logging.getLogger(__name__)


@dataclass(frozen=True)
class PasswordResetPolicy:
    """The password-reset rules (spec 01-03 Q1, Q17; 01-05 Q3; design D2).

    Business rules, not deployment options, so they are not environment variables.

    Attributes:
        link_ttl: How long a reset link stays usable.
        max_per_window: How many accepted requests one normalised Email gets per
            ``window``.
        window: The sliding counting window of ``max_per_window``; a request counts
            while its ``created_at`` is strictly after ``window_start(now)``.

    Raises:
        ValueError: From the constructor when ``max_per_window`` is below 1 or a
            duration is not positive.
    """

    link_ttl: timedelta = timedelta(minutes=30)
    max_per_window: int = 5
    window: timedelta = timedelta(hours=1)

    def __post_init__(self) -> None:
        """Refuse values the rules cannot honour."""
        if self.max_per_window < 1:
            raise ValueError("max_per_window: must be at least 1")
        if self.link_ttl <= timedelta(0):
            raise ValueError("link_ttl: must be positive")
        if self.window <= timedelta(0):
            raise ValueError("window: must be positive")

    def expires_at(self, now: datetime) -> datetime:
        """Return when a reset link created at ``now`` stops being usable."""
        return now + self.link_ttl

    def window_start(self, now: datetime) -> datetime:
        """Return the exclusive start of the counting window ending at ``now``."""
        return now - self.window


@dataclass(frozen=True)
class PendingResetMail:
    """A reset mail still to be queued once the response has been sent.

    Lives in memory only: neither field reaches the database, a log line or ``repr``.

    Attributes:
        to: The normalised Email of the account.
        raw_token: The raw link value; only its hash is stored.
    """

    to: str = field(repr=False)
    raw_token: str = field(repr=False)


@dataclass(frozen=True)
class ResetRequestOutcome:
    """What ``PasswordResetService.request`` returns to the router.

    Attributes:
        data: The response ``data``; the same empty object on every path.
        pending: The mail to queue after the response, or ``None`` when no mail is due
            (no account, an account that may not sign in, the hourly limit reached, or
            an Email too long to have an account).
    """

    data: PasswordResetAcceptedData
    pending: PendingResetMail | None


def _accepted(pending: PendingResetMail | None = None) -> ResetRequestOutcome:
    return ResetRequestOutcome(data=PasswordResetAcceptedData(), pending=pending)


@final
@sealed_service
class PasswordResetService:
    """Accepts password-reset requests and queues their mail; owns the request transaction.

    Args:
        db: The request's session; committed here, never by the repositories.
        policy: The link lifetime and the hourly limit.
        composer: Builds the reset mail and its link.
        mail: The mail entry; ``enqueue`` is called only from ``deliver``.
        users: Looks the Email up; built over ``db`` when omitted.
        requests: Counts, adds and purges request rows; built over ``db`` when omitted.
        tokens: Invalidates and adds password links; built over ``db`` when omitted.
        unsent_link: Receives the link when no mail service is configured;
            ``record_unsent_link`` when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        policy: PasswordResetPolicy,
        composer: PasswordResetMailComposer,
        mail: MailService,
        users: UserRepository | None = None,
        requests: PasswordResetRequestRepository | None = None,
        tokens: PasswordTokenRepository | None = None,
        unsent_link: Callable[[str, str], None] = record_unsent_link,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._policy = policy
        self._composer = composer
        self._mail = mail
        self._users = users or UserRepository(db)
        self._requests = requests or PasswordResetRequestRepository(db)
        self._tokens = tokens or PasswordTokenRepository(db)
        self._unsent_link = unsent_link

    async def request(self, email: str, now: datetime) -> ResetRequestOutcome:
        """Record one reset request and, for an account that may sign in, a new reset link.

        Every Email runs the same steps: purge request rows at or before the window start,
        look the Email up, count its requests in the window, add one request row and
        commit. An account that is active and not anonymised (with or without a local
        password), checked again on its locked and re-read row, also has every open link
        invalidated and a new 30-minute reset link added before the commit. At the hourly
        limit the steps stop after the count and only the purge is committed. An Email
        longer than 254 characters once normalised cannot have an account; nothing is read
        or written for it. The data returned is the same empty object on every path.

        Args:
            email: The trimmed Email as submitted; normalised here.
            now: The current time; injected so tests never wait.

        Returns:
            The response data and the mail to queue after the response, if any.

        Side effects:
            One commit (two when the open-link index collides once and the steps are
            redone). No mail is queued here.

        Raises:
            IntegrityError: The open-link index collided twice in a row (two simultaneous
                requests for one account on PostgreSQL); answered ``500``.
        """
        try:
            normalized = normalize_email(email)
        except EmailTooLongError:
            return _accepted()
        try:
            return await self._attempt(normalized, now)
        except IntegrityError:
            await self._db.rollback()
        try:
            return await self._attempt(normalized, now)
        except IntegrityError:
            await self._db.rollback()
            raise

    async def deliver(self, pending: PendingResetMail | None) -> None:
        """Queue the reset mail once; run after the response has been sent.

        Uses only the composer, the mail entry and the unsent-link channel, never the
        request's database session, and raises nothing: the response is already sent.

        Args:
            pending: The mail from ``request``; ``None`` returns at once.

        Side effects:
            One ``MailService.enqueue``. When no mail service is configured the link goes
            to the unsent-link channel. When the queue refuses the mail one warning without
            the recipient or the link is logged; the request still counts and the links it
            invalidated stay invalidated (clarification D1, D2).
        """
        if pending is None:
            return
        link = self._composer.link_for(pending.raw_token)
        message = self._composer.reset(pending.to, link)
        try:
            dispatch = await self._mail.enqueue(message)
        except MailQueueUnavailableError:
            _log.warning("kind=%s outcome=queue_unavailable", MAIL_KIND)
            return
        if dispatch.status is DispatchStatus.NOT_CONFIGURED:
            self._unsent_link(MAIL_KIND, link)

    async def _attempt(self, normalized: str, now: datetime) -> ResetRequestOutcome:
        """Run steps 2-8 once; an ``IntegrityError`` from the commit propagates."""
        window_start = self._policy.window_start(now)
        await self._requests.purge_before(window_start)
        account = await self._users.get_by_email(normalized)
        if (
            await self._requests.count_since(normalized, window_start)
            >= self._policy.max_per_window
        ):
            await self._db.commit()
            return _accepted()
        self._requests.add(
            AccountPasswordResetRequest(id=uuid.uuid4(), email=normalized, created_at=now)
        )
        pending: PendingResetMail | None = None
        locked = None
        if account is not None and may_sign_in(account):
            locked = await self._enter(account.id, normalized)
        if locked is not None:
            await self._tokens.invalidate_open_for_user(locked, now)
            raw_token = new_opaque_token()
            self._tokens.add(
                locked,
                AccountPasswordToken(
                    id=uuid.uuid4(),
                    user_id=locked.id,
                    purpose="reset",
                    token_hash=hash_token(raw_token),
                    expires_at=self._policy.expires_at(now),
                    used_at=None,
                    invalidated_at=None,
                    created_at=now,
                ),
            )
            pending = PendingResetMail(to=normalized, raw_token=raw_token)
        await self._db.commit()
        return _accepted(pending)

    async def _enter(self, user_id: uuid.UUID, normalized: str) -> LockedAccount | None:
        """Enter the account write gate for the account found by the lookup.

        A deactivation or deletion that committed after the lookup shows in the re-read,
        so no link is written or mailed for it; one not yet committed waits for this
        transaction. Returns ``None`` when the account is gone, may no longer sign in or
        its Email changed.
        """
        requirement = AccountRequirement(state="may_sign_in", email=normalized)
        try:
            return await self._gate.enter(user_id, requirement)
        except AccountGateRefused:
            return None


def get_password_reset_service(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PasswordResetService:
    """FastAPI dependency: a ``PasswordResetService`` over the request's session.

    Takes the mail service from ``app.state.mail_service`` and ``PUBLIC_BASE_URL`` from
    ``app.state.settings``; the service itself never reads ``app.state`` (design D2).
    Never refuses: with no mail service, links go to the unsent-link channel.
    """
    settings: Settings = request.app.state.settings
    return PasswordResetService(
        db,
        policy=PasswordResetPolicy(),
        composer=PasswordResetMailComposer(settings.public_base_url),
        mail=request.app.state.mail_service,
    )
