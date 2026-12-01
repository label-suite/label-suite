"""The daily purge of account records (spec ``account-retention``; design D8–D11).

``RetentionPolicy`` holds the cutoffs. A login session ended at the earliest of its
``revoked_at``, ``started_at`` plus 90 days and ``last_seen_at`` plus 7 days, so "ended
at or before the cutoff" is three column-against-value comparisons and needs no date
arithmetic in SQL. The cutoff is now minus 13 calendar months (``months_before``).
"""

import calendar
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Protocol

from sqlalchemy.orm import Session

from app.core.clock import Clock, utc_now
from app.modules.account.repository.retention import RetentionRepository
from app.modules.account.service.password_reset import PasswordResetPolicy
from app.modules.account.service.registration import RegistrationPolicy
from app.modules.account.service.session import SessionPolicy

__all__ = [
    "AccountRetentionService",
    "NoSessionReferences",
    "RetentionOutcome",
    "RetentionPolicy",
    "SessionCutoffs",
    "SessionReferenceChecker",
    "TokenCutoffs",
    "months_before",
]


def months_before(moment: datetime, months: int) -> datetime:
    """Return ``moment`` moved back ``months`` calendar months, time of day kept.

    When the target month has no such day (31 March back to February), the last day of
    the target month is used.
    """
    index = moment.year * 12 + (moment.month - 1) - months
    year, month = divmod(index, 12)
    month += 1
    day = min(moment.day, calendar.monthrange(year, month)[1])
    return moment.replace(year=year, month=month, day=day)


@dataclass(frozen=True)
class SessionCutoffs:
    """A login session is due when any of the three holds.

    Attributes:
        revoked_before: ``revoked_at`` at or before this.
        started_before: ``started_at`` at or before this (the 90-day end is due).
        seen_before: ``last_seen_at`` at or before this (the 7-day end is due).
    """

    revoked_before: datetime
    started_before: datetime
    seen_before: datetime


@dataclass(frozen=True)
class TokenCutoffs:
    """The refresh tokens of a naturally ended session are due when either holds.

    Attributes:
        started_before: The session's ``started_at`` at or before this.
        seen_before: The session's ``last_seen_at`` at or before this.
    """

    started_before: datetime
    seen_before: datetime


@dataclass(frozen=True)
class RetentionPolicy:
    """The retention rules (spec 01-05 §登入狀態紀錄的保留與到期清理, Q17, Q22).

    The session limits, the registration retention and the reset window come from
    the policies that already own them, so no number is written twice.

    Attributes:
        session_retention_months: How many calendar months an ended session is kept.
        token_grace_after_natural_end: How long after a session's natural end its
            refresh tokens are kept.
        batch_size: How many rows one batch, one transaction, handles.
        time_budget: How long one run may keep starting batches.
        sessions: The session limits.
        registration: The registration request retention.
        password_reset: The password-reset counting window.

    A pending Email change has no retention of its own: it is due once its link has
    expired, so its bound is the run's own ``now``.

    Raises:
        ValueError: No months, a negative grace, an empty batch or no time budget.
    """

    session_retention_months: int = 13
    token_grace_after_natural_end: timedelta = timedelta(days=1)
    batch_size: int = 500
    time_budget: timedelta = timedelta(seconds=240)
    sessions: SessionPolicy = field(default_factory=SessionPolicy)
    registration: RegistrationPolicy = field(default_factory=RegistrationPolicy)
    password_reset: PasswordResetPolicy = field(default_factory=PasswordResetPolicy)

    def __post_init__(self) -> None:
        """Refuse values a run cannot honour."""
        if self.session_retention_months < 1:
            raise ValueError("session_retention_months must be at least 1")
        if self.token_grace_after_natural_end < timedelta(0):
            raise ValueError("token_grace_after_natural_end must not be negative")
        if self.batch_size < 1:
            raise ValueError("batch_size must be at least 1")
        if self.time_budget <= timedelta(0):
            raise ValueError("time_budget must be positive")

    def session_cutoffs(self, now: datetime) -> SessionCutoffs:
        """Return the bounds of sessions ended ``session_retention_months`` before ``now``."""
        cutoff = months_before(now, self.session_retention_months)
        return SessionCutoffs(
            revoked_before=cutoff,
            started_before=cutoff - self.sessions.absolute_limit,
            seen_before=cutoff - self.sessions.idle_limit,
        )

    def token_cutoffs(self, now: datetime) -> TokenCutoffs:
        """Return the bounds of sessions that ended naturally a grace before ``now``."""
        grace = self.token_grace_after_natural_end
        return TokenCutoffs(
            started_before=now - self.sessions.absolute_limit - grace,
            seen_before=now - self.sessions.idle_limit - grace,
        )

    def registration_before(self, now: datetime) -> datetime:
        """Return the expiry before which a registration request is due."""
        return self.registration.purge_before(now)

    def password_reset_before(self, now: datetime) -> datetime:
        """Return the creation time at or before which a reset request is due."""
        return self.password_reset.window_start(now)

    def email_change_before(self, now: datetime) -> datetime:
        """Return the expiry at or before which a pending Email change is due: ``now``."""
        return now


@dataclass(frozen=True)
class RetentionOutcome:
    """What one purge run did; counts only, so it can go into a log line.

    Attributes:
        removed: Rows deleted.
        scrubbed: Sessions whose source information was cleared instead.
        batches: Batches committed.
        complete: Whether the run ran out of due rows within its time budget.
    """

    removed: int
    scrubbed: int
    batches: int
    complete: bool


class SessionReferenceChecker(Protocol):
    """Tells which login sessions annotation work still refers to (design D10)."""

    def referenced(self, db: Session, session_ids: Sequence[uuid.UUID]) -> set[uuid.UUID]:
        """Return the IDs among ``session_ids`` that must keep their row."""
        ...


class NoSessionReferences:
    """The default checker: no annotation work exists yet, so nothing is referenced."""

    def referenced(self, db: Session, session_ids: Sequence[uuid.UUID]) -> set[uuid.UUID]:
        """Return an empty set."""
        return set()


class AccountRetentionService:
    """Runs the daily purges on the worker's sync session; one transaction per batch.

    Each purge selects due rows in batches of ``policy.batch_size``, commits every batch,
    and stops starting batches once ``policy.time_budget`` has passed since it began, so
    a run that does not finish keeps what it committed and the next day carries on.
    Errors are not caught: the batch in flight is rolled back by ``worker_session`` and
    the exception reaches the task unchanged.

    Args:
        db: The worker's sync session (``worker_session(self.app)``).
        policy: The retention rules; ``RetentionPolicy()`` when omitted.
        references: Which sessions must keep their row; ``NoSessionReferences()`` when
            omitted.
        clock: Where "now" and the time budget come from (B13).
    """

    def __init__(
        self,
        db: Session,
        *,
        policy: RetentionPolicy | None = None,
        references: SessionReferenceChecker | None = None,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._repository = RetentionRepository(db)
        self._policy = policy or RetentionPolicy()
        self._references = references or NoSessionReferences()
        self._clock = clock

    def purge_login_sessions(self) -> RetentionOutcome:
        """Delete ended sessions kept past the retention period, or clear their source.

        A due session that annotation work refers to keeps its row with ``source_info``
        cleared; every other due session is deleted with its refresh tokens. Nothing
        else on a session is ever written, so no session comes back to life.

        Side effects:
            Deletes and updates ``account_session`` and ``account_refresh_token`` rows,
            committing after each batch.
        """
        started = self._clock()
        cutoffs = self._policy.session_cutoffs(started)

        def batch() -> tuple[int, int]:
            ids = self._repository.ended_session_batch(
                cutoffs.revoked_before,
                cutoffs.started_before,
                cutoffs.seen_before,
                self._policy.batch_size,
            )
            if not ids:
                return 0, 0
            kept = self._references.referenced(self._db, ids)
            removed = self._repository.delete_sessions([i for i in ids if i not in kept])
            scrubbed = self._repository.scrub_source_info([i for i in ids if i in kept])
            return removed, scrubbed

        return self._in_batches(started, batch)

    def purge_refresh_tokens(self) -> RetentionOutcome:
        """Delete the refresh tokens of ended sessions; sessions themselves stay.

        Tokens of a revoked session go at once; those of a session that ended naturally
        go one day after its end. Tokens of active sessions are never touched.

        Side effects:
            Deletes ``account_refresh_token`` rows, committing after each batch.
        """
        started = self._clock()
        cutoffs = self._policy.token_cutoffs(started)
        size = self._policy.batch_size
        return self._in_batches(
            started,
            lambda: (
                self._repository.delete_tokens_of_ended_sessions(
                    cutoffs.started_before, cutoffs.seen_before, size
                ),
                0,
            ),
        )

    def purge_registration_requests(self) -> RetentionOutcome:
        """Delete registration requests expired longer than the retention after expiry.

        Side effects:
            Deletes ``account_registration_request`` rows, committing after each batch.
        """
        started = self._clock()
        before = self._policy.registration_before(started)
        size = self._policy.batch_size
        return self._in_batches(
            started, lambda: (self._repository.delete_registration_requests(before, size), 0)
        )

    def purge_password_reset_requests(self) -> RetentionOutcome:
        """Delete password-reset requests older than the counting window.

        Side effects:
            Deletes ``account_password_reset_request`` rows, committing after each batch.
        """
        started = self._clock()
        before = self._policy.password_reset_before(started)
        size = self._policy.batch_size
        return self._in_batches(
            started, lambda: (self._repository.delete_password_reset_requests(before, size), 0)
        )

    def purge_email_change_requests(self) -> RetentionOutcome:
        """Delete pending Email changes whose verification link has expired.

        Side effects:
            Deletes ``account_email_change_request`` rows, committing after each batch.
        """
        started = self._clock()
        before = self._policy.email_change_before(started)
        size = self._policy.batch_size
        return self._in_batches(
            started, lambda: (self._repository.delete_email_change_requests(before, size), 0)
        )

    def _in_batches(
        self, started: datetime, batch: Callable[[], tuple[int, int]]
    ) -> RetentionOutcome:
        removed = scrubbed = batches = 0
        while True:
            batch_removed, batch_scrubbed = batch()
            if batch_removed + batch_scrubbed == 0:
                return RetentionOutcome(removed, scrubbed, batches, complete=True)
            self._db.commit()
            removed, scrubbed, batches = (
                removed + batch_removed,
                scrubbed + batch_scrubbed,
                batches + 1,
            )
            if self._clock() - started >= self._policy.time_budget:
                return RetentionOutcome(removed, scrubbed, batches, complete=False)
