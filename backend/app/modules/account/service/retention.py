"""The daily purge of account records (spec ``account-retention``; design D8–D11).

``RetentionPolicy`` holds the cutoffs. A login session ended at the earliest of its
``revoked_at``, ``started_at`` plus 90 days and ``last_seen_at`` plus 7 days, so "ended
at or before the cutoff" is three column-against-value comparisons and needs no date
arithmetic in SQL. The cutoff is now minus 13 calendar months (``months_before``).
"""

import calendar
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from app.modules.account.service.password_reset import PasswordResetPolicy
from app.modules.account.service.registration import RegistrationPolicy
from app.modules.account.service.session import SessionPolicy

__all__ = [
    "RetentionOutcome",
    "RetentionPolicy",
    "SessionCutoffs",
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
