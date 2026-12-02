"""A stand-in for the sign-in failure store at the Redis boundary (design D6).

``FakeLoginFailureStore`` follows the same rules as the Lua script of
``RedisLoginFailureStore``: an attempt at the limit is refused without counting or
touching the TTL; a counted attempt below the limit sets the TTL to ``idle_seconds``,
the one that reaches the limit sets it to ``lock_seconds``; an expired key counts from 0.
``hit`` follows the fixed-window script: a hit at the limit is refused without counting,
and only the first counted hit sets the TTL, to ``window_seconds``.
Time comes from the injected clock, ``tests.support.clock.fake_utc_now`` by default, so a
test moves it with ``set_fake_now`` instead of sleeping. ``available = False`` makes every
call raise ``LoginFailureStoreUnavailable``, as an unreachable Redis does.

The shared fixtures put one instance into ``app.state.login_failure_store``,
``app.state.reauth_attempt_store`` and ``app.state.email_change_limit_store``, as
production shares one store, so no test app ever reaches a real Redis.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from app.core.clock import Clock
from app.modules.account.repository.login_failures import LoginFailureStoreUnavailable
from tests.support.clock import fake_utc_now

__all__ = ["FakeLoginFailureStore"]


@dataclass
class _Entry:
    count: int
    expires_at: datetime


class FakeLoginFailureStore:
    """In-memory counts with the TTL rules of the real store's two scripts.

    Args:
        clock: Where "now" comes from; ``fake_utc_now`` by default.
    """

    def __init__(self, clock: Clock = fake_utc_now) -> None:
        self._clock = clock
        self._entries: dict[str, _Entry] = {}
        self.available = True
        self.attempts: list[str] = []
        self.hits: list[str] = []
        self.cleared: list[str] = []

    async def attempt(
        self, key: str, max_attempts: int, lock_seconds: int, idle_seconds: int
    ) -> bool:
        """Count one attempt on ``key`` unless it is at ``max_attempts``."""
        self._check_available()
        self.attempts.append(key)
        now = self._clock()
        entry = self._live(key, now)
        count = entry.count if entry else 0
        if count >= max_attempts:
            return False
        count += 1
        ttl = lock_seconds if count >= max_attempts else idle_seconds
        self._entries[key] = _Entry(count, now + timedelta(seconds=ttl))
        return True

    async def hit(self, key: str, limit: int, window_seconds: int) -> bool:
        """Count one hit on ``key`` unless it is at ``limit``; the first sets the window."""
        self._check_available()
        self.hits.append(key)
        now = self._clock()
        entry = self._live(key, now)
        if entry is None:
            entry = _Entry(0, now + timedelta(seconds=window_seconds))
        if entry.count >= limit:
            return False
        self._entries[key] = _Entry(entry.count + 1, entry.expires_at)
        return True

    async def clear(self, key: str) -> None:
        """Delete ``key``."""
        self._check_available()
        self.cleared.append(key)
        self._entries.pop(key, None)

    def count(self, key: str) -> int:
        """Return the live count of ``key`` (0 when missing or expired)."""
        entry = self._live(key, self._clock())
        return entry.count if entry else 0

    def keys(self) -> list[str]:
        """Return every key that is still live."""
        now = self._clock()
        return [key for key in list(self._entries) if self._live(key, now)]

    def _live(self, key: str, now: datetime) -> _Entry | None:
        entry = self._entries.get(key)
        if entry is not None and entry.expires_at <= now:
            del self._entries[key]
            return None
        return entry

    def _check_available(self) -> None:
        if not self.available:
            raise LoginFailureStoreUnavailable(ConnectionError)
