"""Self-registration: submitting the form and using the link (spec ``self-registration``).

``RegistrationService.submit`` owns the submit transaction and hands the mail to
``app.mail`` only after the commit (backend-agent-rules B4). Both Email paths, with or
without an account, do the same work in the same order; only the mail that is composed
differs (system-design §防止從回應或時間推知帳號是否存在). ``RegistrationService.verify``
owns the link transaction: the account is created only there, together with its first
session (system-design §點連結：步驟與交易). The values the specification fixes live in
``RegistrationPolicy``.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Annotated, final

from fastapi import Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.db import get_db
from app.core.email_identity import normalize_email
from app.core.passwords import PasswordHasher
from app.core.tokens import hash_token, new_opaque_token
from app.mail import DispatchStatus, MailMessage, MailQueueUnavailableError, MailService
from app.modules.account.models import AccountRegistrationRequest, User
from app.modules.account.repository import RegistrationRequestRepository, UserRepository
from app.modules.account.schemas import RegistrationAcceptedData
from app.modules.account.service.account_gate import (
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    sealed_service,
)
from app.modules.account.service.errors import (
    LinkUnusableError,
    RegistrationQueueUnavailableError,
    RegistrationUnavailableError,
)
from app.modules.account.service.registration_mail import RegistrationMailComposer
from app.modules.account.service.session import (
    IssuedSession,
    SessionService,
    SourceInfo,
    get_session_service,
)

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


@final
@sealed_service
class RegistrationService:
    """Accepts self-registration submissions and their links; owns both transactions.

    Args:
        db: The request's session; committed here, never by the repositories.
        policy: The link lifetime, the hourly limit and the purge period.
        sessions: Starts the new account's session and ends the one it replaces; it
            never commits on these paths.
        composer: Builds the two mails and the link; ``None`` when ``PUBLIC_BASE_URL``
            is unset, which only ``verify`` tolerates.
        mail: The mail entry; ``enqueue`` is called only after the commit.
        hasher: Hashes the password; a default ``PasswordHasher`` when omitted.
        users: Looks the Email up; built over ``db`` when omitted.
        requests: Stores the request rows; built over ``db`` when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        policy: RegistrationPolicy,
        sessions: SessionService,
        composer: RegistrationMailComposer | None,
        mail: MailService,
        hasher: PasswordHasher | None = None,
        users: UserRepository | None = None,
        requests: RegistrationRequestRepository | None = None,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._policy = policy
        self._sessions = sessions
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
        the result is the same; the count is repeated before the one retry of a
        colliding insert, so a race cannot exceed the limit.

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
            RegistrationUnavailableError: No composer, because ``PUBLIC_BASE_URL`` is
                unset; settings require it whenever mail is configured, so this only
                fails closed. Nothing is written.
            RegistrationQueueUnavailableError: The mail could not be queued.
            IntegrityError: The open-request index collided twice in a row (two
                simultaneous submissions for one Email on PostgreSQL); answered ``500``.
        """
        composer = self._composer
        if composer is None:
            raise RegistrationUnavailableError
        normalized = normalize_email(email)
        await self._requests.purge_expired(self._policy.purge_before(now))
        account = await self._users.get_by_email(normalized)
        hashed = await self._hasher.hash(password)
        if await self._limit_reached(normalized, now):
            await self._db.commit()
            return RegistrationAcceptedData(email=normalized)
        stored = await self._store(normalized, name, hashed, now)
        if stored is None:
            await self._db.commit()
            return RegistrationAcceptedData(email=normalized)
        row, raw_token = stored
        if account is None:
            message = composer.verification(normalized, name, composer.link_for(raw_token))
        else:
            message = composer.existing_account(normalized)
        await self._enqueue_or_withdraw(message, row.id)
        return RegistrationAcceptedData(email=normalized)

    async def verify(
        self,
        raw_token: str,
        source: SourceInfo,
        now: datetime,
        replaced_refresh: str | None,
    ) -> IssuedSession:
        """Use a registration link: create the account and start its session.

        One transaction: use the link with a conditional update, check the Email has no
        account yet, add the account (role ``user``, active, the submitted name and
        password hash), invalidate the Email's other open links, end the session this
        device had, start the new one and commit. Whether mail is configured is not
        read, so links mailed before the mail service was removed still work. A repeat
        of an already committed call finds the link used and fails; no session is
        replayed.

        Args:
            raw_token: The token from the link, as posted.
            source: Where the request came from, stored on the new session.
            now: The current time; injected so tests never wait.
            replaced_refresh: The refresh cookie this device sent, if any; its session
                ends without a logout being recorded.

        Returns:
            The new session's credentials and the new account.

        Side effects:
            Commits on success. On failure everything is rolled back: the link stays
            unused and the device's session is untouched.

        Raises:
            LinkUnusableError: Unknown, expired, used or invalidated link, or the Email
                already has an account (found by the lookup or by the unique index on
                ``users.email`` when another path created it at the same moment).
        """
        try:
            user = await self._use_and_create(raw_token, now)
        except LinkUnusableError:
            await self._db.rollback()
            raise
        # The account was just inserted, so it exists; a refusal is a programming error.
        account = await self._gate.enter(user.id, AccountRequirement(state="exists"))
        await self._requests.invalidate_open_for_email(user.email, now)
        if replaced_refresh:
            await self._sessions.end_on_this_device(replaced_refresh, now)
        issued = await self._sessions.start(account, source, now)
        await self._db.commit()
        return issued

    async def _use_and_create(self, raw_token: str, now: datetime) -> User:
        """Use the link and add its account; raise ``LinkUnusableError`` for any refusal."""
        row = await self._requests.get_by_token_hash(hash_token(raw_token))
        if row is None:
            raise LinkUnusableError
        email, name, hashed = row.email, row.name, row.hashed_password
        if not await self._requests.use_if_usable(row.id, now):
            raise LinkUnusableError
        if await self._users.get_by_email(email) is not None:
            raise LinkUnusableError
        user = User(
            id=uuid.uuid4(),
            email=email,
            name=name,
            hashed_password=hashed,
            role="user",
            is_active=True,
        )
        self._users.add(user)
        try:
            await self._db.flush()
        except IntegrityError as exc:
            raise LinkUnusableError from exc
        return user

    async def _limit_reached(self, normalized: str, now: datetime) -> bool:
        limit = self._policy.max_per_window
        if limit is None:
            return False
        count = await self._requests.count_since(normalized, self._policy.window_start(now))
        return count >= limit

    async def _store(
        self, normalized: str, name: str, hashed: str, now: datetime
    ) -> tuple[AccountRegistrationRequest, str] | None:
        """Invalidate the open links, insert a new row and commit; redo once on a collision.

        Returns ``None`` when, after a collision, the hourly limit is found reached.
        """
        try:
            return await self._insert(normalized, name, hashed, now)
        except IntegrityError:
            await self._db.rollback()
        if await self._limit_reached(normalized, now):
            return None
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
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
) -> RegistrationService:
    """FastAPI dependency: a ``RegistrationService`` over the request's session.

    Takes the mail service from ``app.state.mail_service`` and ``PUBLIC_BASE_URL`` from
    ``app.state.settings``; the service itself never reads ``app.state`` (design D1).
    Never refuses: with ``PUBLIC_BASE_URL`` unset there is no composer, ``submit``
    refuses and ``verify`` still works, so links mailed before the mail settings were
    removed stay usable.
    """
    settings: Settings = request.app.state.settings
    base_url = settings.public_base_url
    return RegistrationService(
        db,
        policy=RegistrationPolicy(),
        sessions=sessions,
        composer=None if base_url is None else RegistrationMailComposer(base_url),
        mail=request.app.state.mail_service,
    )
