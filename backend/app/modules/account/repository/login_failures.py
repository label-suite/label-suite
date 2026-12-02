"""The Redis store of the attempt counts (spec ``login-lockout``; design D2–D4).

``RedisLoginFailureStore`` implements the service layer's ``LoginFailureStore`` and
``WindowCounterStore``. Its ``attempt`` is one Lua script, so "refuse when at the limit,
otherwise count and set the TTL" is atomic: of any number of concurrent attempts on one
key, at most ``max_attempts`` are let through per lock period. Below the limit each
counted attempt resets the TTL to ``idle_seconds``; the attempt that reaches the limit
sets it to ``lock_seconds``; a refused attempt neither counts nor touches the TTL.

Its ``hit`` is a second Lua script for a fixed window (email-change system-design D10,
T2): the first counted hit sets the TTL to ``window_seconds`` and later hits never move
it, so the window starts at the first hit; a hit at the limit is refused uncounted.

Every connection, timeout or server error becomes ``LoginFailureStoreUnavailable``, which
carries no text: neither the key nor the Redis address can reach a log through it. The
exception lives here rather than in the service layer because the layers contract lets the
service import the repository but not the other way round.
"""

from typing import Final

from redis.asyncio import Redis
from redis.asyncio.retry import Retry
from redis.backoff import NoBackoff
from redis.exceptions import RedisError

__all__ = ["LoginFailureStoreUnavailable", "RedisLoginFailureStore"]

TIMEOUT_SECONDS: Final = 0.5
"""Both the connect and the read/write timeout; a dead Redis costs a sign-in about a second."""

_ATTEMPT_SCRIPT: Final = """
local n = tonumber(redis.call('GET', KEYS[1]) or '0')
if n >= tonumber(ARGV[1]) then
  return 0
end
n = redis.call('INCR', KEYS[1])
if n >= tonumber(ARGV[1]) then
  redis.call('EXPIRE', KEYS[1], ARGV[2])
else
  redis.call('EXPIRE', KEYS[1], ARGV[3])
end
return 1
"""

_HIT_SCRIPT: Final = """
local n = tonumber(redis.call('GET', KEYS[1]) or '0')
if n >= tonumber(ARGV[1]) then
  return 0
end
redis.call('INCR', KEYS[1])
if redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[2])
end
return 1
"""

_UNAVAILABLE: Final = (RedisError, OSError, TimeoutError)


class LoginFailureStoreUnavailable(Exception):
    """The failure-count store could not be reached or answered with an error.

    Raised without arguments and without a chained cause, so it carries no address,
    key or server message; only the class of the original error is kept, for the log.

    Attributes:
        cause_type: The class of the error the store caught; the class itself carries
            no data.
    """

    def __init__(self, cause_type: type[BaseException] | None = None) -> None:
        super().__init__()
        self.cause_type: type[BaseException] = cause_type or type(self)


class RedisLoginFailureStore:
    """Counts attempts per key in Redis; one Lua script per ``attempt`` or ``hit``.

    Args:
        client: An async Redis client on the lockout database; the store owns it and
            closes it in ``aclose``.
    """

    def __init__(self, client: Redis) -> None:
        self._client = client
        self._attempt = client.register_script(_ATTEMPT_SCRIPT)
        self._hit = client.register_script(_HIT_SCRIPT)

    @classmethod
    def from_url(cls, url: str) -> "RedisLoginFailureStore":
        """Build a store on ``url`` without connecting.

        The client connects lazily on the first command, with 0.5-second connect and
        read/write timeouts and no retry, so building the store never touches the network.

        Args:
            url: The Redis URL including the lockout database (``Settings.lockout_redis_url``).
        """
        client = Redis.from_url(
            url,
            socket_connect_timeout=TIMEOUT_SECONDS,
            socket_timeout=TIMEOUT_SECONDS,
            retry=Retry(NoBackoff(), 0),
        )
        return cls(client)

    async def attempt(
        self, key: str, max_attempts: int, lock_seconds: int, idle_seconds: int
    ) -> bool:
        """Count one attempt on ``key`` unless it already reached ``max_attempts``.

        Args:
            key: The count key; an HMAC that carries no Email or address.
            max_attempts: The limit; the attempt that reaches it starts the lock.
            lock_seconds: The TTL set by the attempt that reaches the limit.
            idle_seconds: The TTL set by every counted attempt below the limit.

        Returns:
            ``True`` when the attempt was counted and may go on; ``False`` when the key
            is at the limit, in which case nothing was changed.

        Raises:
            LoginFailureStoreUnavailable: Redis could not be reached, timed out or failed.
        """
        try:
            allowed = await self._attempt(
                keys=[key], args=[max_attempts, lock_seconds, idle_seconds]
            )
        except _UNAVAILABLE as error:
            raise LoginFailureStoreUnavailable(type(error)) from None
        return int(allowed) == 1

    async def hit(self, key: str, limit: int, window_seconds: int) -> bool:
        """Count one hit on ``key`` in a fixed window unless it already reached ``limit``.

        Args:
            key: The count key; an HMAC that carries no account identifier.
            limit: How many hits the window lets through.
            window_seconds: The window's length; set as the TTL only when the key has
                none, so the window starts at the first counted hit.

        Returns:
            ``True`` when the hit was counted and may go on; ``False`` when the key is
            at the limit, in which case nothing was changed.

        Raises:
            LoginFailureStoreUnavailable: Redis could not be reached, timed out or failed.
        """
        try:
            allowed = await self._hit(keys=[key], args=[limit, window_seconds])
        except _UNAVAILABLE as error:
            raise LoginFailureStoreUnavailable(type(error)) from None
        return int(allowed) == 1

    async def clear(self, key: str) -> None:
        """Delete ``key``; a missing key is not an error.

        Raises:
            LoginFailureStoreUnavailable: Redis could not be reached, timed out or failed.
        """
        try:
            await self._client.delete(key)
        except _UNAVAILABLE as error:
            raise LoginFailureStoreUnavailable(type(error)) from None

    async def aclose(self) -> None:
        """Close the client's connections; the store must not be used afterwards."""
        await self._client.aclose()
