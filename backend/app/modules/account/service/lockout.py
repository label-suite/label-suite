"""Sign-in lockout (spec ``login-lockout``; design D2–D5).

``LoginFailureStore`` is where the attempt counts live. The service layer only knows
this protocol; the Redis implementation is ``RedisLoginFailureStore`` in the repository
layer, so nothing here imports ``redis``.
"""

from typing import Protocol

__all__ = ["LoginFailureStore"]


class LoginFailureStore(Protocol):
    """Where the attempt counts live; ``RedisLoginFailureStore`` in production.

    Every method raises ``LoginFailureStoreUnavailable`` when the store cannot answer.
    """

    async def attempt(
        self, key: str, max_attempts: int, lock_seconds: int, idle_seconds: int
    ) -> bool:
        """Count one attempt unless ``key`` is at ``max_attempts``; return whether it may go on."""
        ...

    async def clear(self, key: str) -> None:
        """Forget every attempt counted on ``key``."""
        ...
