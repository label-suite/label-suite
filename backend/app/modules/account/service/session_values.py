"""Session value objects: the limits, the request's source and an issued session.

Split from ``service/session.py`` by topic so that file stays within the 400-line limit
(backend-agent-rules B11); ``session.py`` re-exports all three.
"""

import json
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from app.modules.account.models import User

__all__ = ["IssuedSession", "SessionPolicy", "SourceInfo"]

_ADDRESS_LIMIT = 64
_USER_AGENT_LIMIT = 512


@dataclass(frozen=True)
class SessionPolicy:
    """The session limits (spec 01-05 §登入狀態能撐多久; system-design T5).

    Attributes:
        absolute_limit: How long a session lasts from sign-in, whatever happens.
        idle_limit: How long a session survives without a refresh.
        access_ttl: How long one access token lasts.
        refresh_grace: How long after a refresh token's first use a second use still
            counts as another tab of the same browser.
        max_grace_reissue: How many extra tokens one refresh token may give within the
            grace period.
    """

    absolute_limit: timedelta = timedelta(days=90)
    idle_limit: timedelta = timedelta(days=7)
    access_ttl: timedelta = timedelta(minutes=15)
    refresh_grace: timedelta = timedelta(seconds=30)
    max_grace_reissue: int = 1

    def is_expired(self, started_at: datetime, last_seen_at: datetime, now: datetime) -> bool:
        """Return whether either limit has been reached at ``now``."""
        return now >= started_at + self.absolute_limit or now >= last_seen_at + self.idle_limit

    def refresh_expiry(self, started_at: datetime, now: datetime) -> datetime:
        """Return when a refresh token issued at ``now`` expires; never past 90 days."""
        return min(now + self.idle_limit, started_at + self.absolute_limit)

    def access_expiry(self, started_at: datetime, now: datetime) -> datetime:
        """Return when an access token issued at ``now`` expires; never past 90 days."""
        return min(now + self.access_ttl, started_at + self.absolute_limit)

    def within_grace(self, consumed_at: datetime, now: datetime) -> bool:
        """Return whether ``now`` is within the grace period after ``consumed_at``."""
        return now - consumed_at <= self.refresh_grace


@dataclass(frozen=True)
class SourceInfo:
    """Where a sign-in came from; stored as personal data on the session.

    Attributes:
        address: The client address as seen by the API (after trusted proxies).
        user_agent: The ``User-Agent`` header, possibly empty.
    """

    address: str
    user_agent: str

    def serialise(self) -> str:
        """Return the truncated JSON text stored in ``account_session.source_info``."""
        return json.dumps(
            {
                "address": self.address[:_ADDRESS_LIMIT],
                "userAgent": self.user_agent[:_USER_AGENT_LIMIT],
            },
            ensure_ascii=False,
        )


@dataclass(frozen=True)
class IssuedSession:
    """The credentials of a session just started or refreshed; the router sets the cookies.

    Attributes:
        session_id: The login session.
        access_token: The access JWT.
        refresh_token: The raw refresh token; only its hash is stored.
        csrf_token: The CSRF value bound to the session.
        expires_at: When the refresh token expires; the cookies live until then.
        user: The account, so the router can build the four response fields.
    """

    session_id: uuid.UUID
    access_token: str
    refresh_token: str
    csrf_token: str
    expires_at: datetime
    user: User
