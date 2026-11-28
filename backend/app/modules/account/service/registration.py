"""Self-registration: submitting the form (spec ``self-registration``; design D1, D2, D4).

``RegistrationService.submit`` owns the submit transaction and hands the mail to
``app.mail`` only after the commit (backend-agent-rules B4). Both Email paths, with or
without an account, do the same work in the same order; only the mail that is composed
differs (system-design §防止從回應或時間推知帳號是否存在). The values the specification
fixes live in ``RegistrationPolicy``.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.db import get_db
from app.core.email_identity import normalize_email
from app.core.passwords import PasswordHasher
from app.core.tokens import hash_token, new_opaque_token
from app.mail import DispatchStatus, MailMessage, MailQueueUnavailableError, MailService
from app.modules.account.models import AccountRegistrationRequest
from app.modules.account.repository import RegistrationRequestRepository, UserRepository
from app.modules.account.schemas import RegistrationAcceptedData
from app.modules.account.service.errors import (
    RegistrationQueueUnavailableError,
    RegistrationUnavailableError,
)
from app.modules.account.service.registration_mail import RegistrationMailComposer

__all__ = [
    "RegistrationPolicy",
    "RegistrationService",
    "get_registration_service",
    "require_self_registration",
]


@dataclass(frozen=True)
class RegistrationPolicy:
    """The registration rules (spec 01-02 Q11, Q14; design D2).

    Attributes:
        link_ttl: How long a registration link stays usable.
        supersede_previous: Whether a new submission invalidates the Email's open
            links. Always true: the partial unique index on open requests assumes it.
        max_per_window: How many accepted submissions one Email gets per ``window``;
            ``None`` for no limit.
        window: The counting window of ``max_per_window``.
        retention_after_expiry: How long an expired row is kept before purging; with
            ``link_ttl`` it must cover ``window``, or rows still being counted would be
            purged.

    Raises:
        ValueError: From the constructor when ``supersede_previous`` is false,
            ``max_per_window`` is below 1, or ``link_ttl + retention_after_expiry`` is
            shorter than ``window``.
    """

    link_ttl: timedelta = timedelta(minutes=30)
    supersede_previous: bool = True
    max_per_window: int | None = 5
    window: timedelta = timedelta(hours=1)
    retention_after_expiry: timedelta = timedelta(minutes=30)

    def __post_init__(self) -> None:
        """Refuse values the schema or the purge cannot honour."""
        if not self.supersede_previous:
            raise ValueError("supersede_previous: must be true (the open-request index needs it)")
        if self.max_per_window is not None and self.max_per_window < 1:
            raise ValueError("max_per_window: must be at least 1, or None for no limit")
        if self.link_ttl + self.retention_after_expiry < self.window:
            raise ValueError("retention_after_expiry: link_ttl plus it must cover the window")

    def expires_at(self, now: datetime) -> datetime:
        """Return when a link created at ``now`` stops being usable."""
        return now + self.link_ttl

    def window_start(self, now: datetime) -> datetime:
        """Return the start of the counting window ending at ``now`` (exclusive)."""
        return now - self.window

    def purge_before(self, now: datetime) -> datetime:
        """Return the expiry before which a row may be purged at ``now``."""
        return now - self.retention_after_expiry


class RegistrationService:
    """Accepts self-registration submissions; owns the submit transaction.

    Args:
        db: The request's session; committed here, never by the repositories.
        policy: The link lifetime, the hourly limit and the purge period.
        composer: Builds the two mails and the link.
        mail: The mail entry; ``enqueue`` is called only after the commit.
        hasher: Hashes the password; a default ``PasswordHasher`` when omitted.
        users: Looks the Email up; built over ``db`` when omitted.
        requests: Stores the request rows; built over ``db`` when omitted.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        policy: RegistrationPolicy,
        composer: RegistrationMailComposer,
        mail: MailService,
        hasher: PasswordHasher | None = None,
        users: UserRepository | None = None,
        requests: RegistrationRequestRepository | None = None,
    ) -> None:
        self._db = db
        self._policy = policy
        self._composer = composer
        self._mail = mail
        self._hasher = hasher or PasswordHasher()
        self._users = users or UserRepository(db)
        self._requests = requests or RegistrationRequestRepository(db)

    async def submit(
        self, name: str, email: str, password: str, now: datetime
    ) -> RegistrationAcceptedData:
        """Record a pending registration and queue its mail; never create an account.

        Whether or not the Email has an account (active, inactive or Google-only), the
        same steps run: purge long-expired rows, look the Email up, hash the password,
        count the hour's submissions, invalidate the Email's open links, insert one row
        and commit, then queue one mail. Only the mail differs: a link for a new Email,
        an existing-account notice without a link otherwise. When the hourly limit is
        reached the steps stop after the count and nothing is stored or mailed, yet
        the result is the same.

        Args:
            name: The trimmed display name.
            email: The Email; normalised again here, which is stable.
            password: The password as typed; only its hash is stored.
            now: The current time; injected so tests never wait.

        Returns:
            The normalised Email, identical for every path.

        Side effects:
            Commits the purge, the invalidation and the new row; queues one mail after
            the commit. If the queue refuses the mail (or reports no mail service), a
            second transaction deletes the new row, so it does not count; invalidated
            links stay invalidated.

        Raises:
            RegistrationQueueUnavailableError: The mail could not be queued.
            IntegrityError: The open-request index collided twice in a row (two
                simultaneous submissions for one Email on PostgreSQL); answered ``500``.
        """
        normalized = normalize_email(email)
        await self._requests.purge_expired(self._policy.purge_before(now))
        account = await self._users.get_by_email(normalized)
        hashed = await self._hasher.hash(password)
        if await self._limit_reached(normalized, now):
            await self._db.commit()
            return RegistrationAcceptedData(email=normalized)
        row, raw_token = await self._store(normalized, name, hashed, now)
        if account is None:
            message = self._composer.verification(
                normalized, name, self._composer.link_for(raw_token)
            )
        else:
            message = self._composer.existing_account(normalized)
        await self._enqueue_or_withdraw(message, row.id)
        return RegistrationAcceptedData(email=normalized)

    async def _limit_reached(self, normalized: str, now: datetime) -> bool:
        limit = self._policy.max_per_window
        if limit is None:
            return False
        count = await self._requests.count_since(normalized, self._policy.window_start(now))
        return count >= limit

    async def _store(
        self, normalized: str, name: str, hashed: str, now: datetime
    ) -> tuple[AccountRegistrationRequest, str]:
        """Invalidate the open links, insert a new row and commit; redo once on a collision."""
        try:
            return await self._insert(normalized, name, hashed, now)
        except IntegrityError:
            await self._db.rollback()
        try:
            return await self._insert(normalized, name, hashed, now)
        except IntegrityError:
            await self._db.rollback()
            raise

    async def _insert(
        self, normalized: str, name: str, hashed: str, now: datetime
    ) -> tuple[AccountRegistrationRequest, str]:
        await self._requests.invalidate_open_for_email(normalized, now)
        raw_token = new_opaque_token()
        row = AccountRegistrationRequest(
            id=uuid.uuid4(),
            email=normalized,
            name=name,
            hashed_password=hashed,
            token_hash=hash_token(raw_token),
            expires_at=self._policy.expires_at(now),
            used_at=None,
            invalidated_at=None,
            created_at=now,
        )
        self._requests.add(row)
        await self._db.commit()
        return row, raw_token

    async def _enqueue_or_withdraw(self, message: MailMessage, request_id: uuid.UUID) -> None:
        """Queue ``message``; if that fails, delete the row and raise the ``503`` error.

        The unsent link is not handed to ``record_unsent_link``: with no mail service,
        no pending request may be kept (spec 01-02 Q10).
        """
        try:
            dispatch = await self._mail.enqueue(message)
        except MailQueueUnavailableError:
            dispatch = None
        if dispatch is not None and dispatch.status is DispatchStatus.QUEUED:
            return
        await self._requests.delete(request_id)
        await self._db.commit()
        raise RegistrationQueueUnavailableError


def require_self_registration(request: Request) -> None:
    """FastAPI dependency: refuse the request when no mail service is configured.

    Mounted in the route's ``dependencies``, so it runs before the body is validated:
    a parseable body gets ``409`` whatever it holds, while a body that is not JSON at
    all fails earlier with ``422``.

    Raises:
        RegistrationUnavailableError: ``RESEND_API_KEY`` and ``MAIL_FROM`` are not both
            set (the same check as ``selfRegistrationEnabled``).
    """
    settings: Settings = request.app.state.settings
    if not settings.mail_configured():
        raise RegistrationUnavailableError


def get_registration_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> RegistrationService:
    """FastAPI dependency: a ``RegistrationService`` over the request's session.

    Takes the mail service from ``app.state.mail_service`` and ``PUBLIC_BASE_URL`` from
    ``app.state.settings``; the service itself never reads ``app.state`` (design D1).

    Raises:
        RegistrationUnavailableError: ``PUBLIC_BASE_URL`` is unset. Settings require it
            whenever mail is configured, so this only fails closed.
    """
    settings: Settings = request.app.state.settings
    if settings.public_base_url is None:
        raise RegistrationUnavailableError
    return RegistrationService(
        db,
        policy=RegistrationPolicy(),
        composer=RegistrationMailComposer(settings.public_base_url),
        mail=request.app.state.mail_service,
    )
