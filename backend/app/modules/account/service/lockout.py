"""Sign-in lockout: the one place that decides whether an Email-and-password sign-in may go on.

Spec ``login-lockout``; design D2–D5. One count per folded Email plus source address: the
first ``max_attempts`` attempts go on, the attempt that reaches the limit starts the lock,
and every attempt during the lock is refused with ``LoginLockedError`` without being
counted. A success clears the count; a count below the limit that sees no attempt for
``idle_reset`` expires. The decision comes before the account lookup, so the answer never
depends on whether the Email has an account.

The count key is ``login-lockout:v1:`` plus ``HMAC-SHA256(TokenKeys.lockout, folded Email
+ a line feed + address)`` in hex, so the store holds no Email or address. When the store cannot
be reached the sign-in goes on uncounted and one ``WARNING`` line is written, carrying
neither the Email, the address, the key nor the store's address (clarification Q1).
"""

import hashlib
import hmac
import logging
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Protocol

from fastapi import Request

from app.core.config import Settings
from app.core.email_identity import fold_email
from app.modules.account.repository.login_failures import (
    LoginFailureStoreUnavailable,
    RedisLoginFailureStore,
)
from app.modules.account.service.errors import LoginLockedError

__all__ = [
    "KEY_PREFIX",
    "LockoutTicket",
    "LoginFailureStore",
    "LoginLockoutPolicy",
    "LoginLockoutService",
    "create_login_failure_store",
    "get_login_lockout_service",
]

KEY_PREFIX = "login-lockout:v1:"
"""The prefix of every count key; the version changes if the key's input ever does."""

_log = logging.getLogger(__name__)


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


@dataclass(frozen=True)
class LoginLockoutPolicy:
    """The lockout rules (spec 01-05 §登入與申請的嘗試次數, Q21, Q23).

    Business rules, not deployment options, so they are not environment variables.

    Attributes:
        max_attempts: How many attempts are judged before the lock starts.
        lock_duration: How long the lock lasts, from the attempt that reached the limit.
        idle_reset: How long a count below the limit lasts without another attempt.

    Raises:
        ValueError: ``max_attempts`` below 1, a duration under one second, or
            ``idle_reset`` not longer than ``lock_duration``.
    """

    max_attempts: int = 10
    lock_duration: timedelta = timedelta(minutes=30)
    idle_reset: timedelta = timedelta(days=30)

    def __post_init__(self) -> None:
        """Refuse values the store cannot honour."""
        if self.max_attempts < 1:
            raise ValueError("max_attempts must be at least 1")
        if min(self.lock_duration, self.idle_reset) < timedelta(seconds=1):
            raise ValueError("lock_duration and idle_reset must be at least one second")
        if self.idle_reset <= self.lock_duration:
            raise ValueError("idle_reset must be longer than lock_duration")

    @property
    def lock_seconds(self) -> int:
        """The lock duration in whole seconds."""
        return int(self.lock_duration.total_seconds())

    @property
    def idle_seconds(self) -> int:
        """The idle reset in whole seconds."""
        return int(self.idle_reset.total_seconds())


@dataclass(frozen=True)
class LockoutTicket:
    """What ``admit`` let through.

    Attributes:
        key: The count key; left out of ``repr`` like everything that could be logged.
        counted: Whether this attempt was really counted; ``False`` when the store was
            unavailable, in which case ``succeeded`` has nothing to clear.
    """

    key: str = field(repr=False)
    counted: bool


class LoginLockoutService:
    """Admits or refuses Email-and-password sign-ins by their recent attempts.

    Args:
        store: Where the counts live.
        key: ``TokenKeys.lockout``, the HMAC key of the count keys.
        policy: The lockout rules; the default ``LoginLockoutPolicy`` when omitted.
    """

    def __init__(
        self, store: LoginFailureStore, key: bytes, policy: LoginLockoutPolicy | None = None
    ) -> None:
        self._store = store
        self._key_bytes = key
        self._policy = policy or LoginLockoutPolicy()

    async def admit(self, email: str, address: str) -> LockoutTicket:
        """Count this attempt, or refuse it while the Email and address are locked.

        Args:
            email: The Email as submitted; folded here, with no length check.
            address: The source address after the trusted proxy; may be empty.

        Returns:
            The ticket to hand to ``succeeded`` after a successful sign-in.

        Raises:
            LoginLockedError: The Email and address are locked; nothing was counted.

        Side effects:
            Counts one attempt in the store. When the store is unavailable, counts
            nothing and writes ``WARNING loginLockout=unavailable step=admit excType=…``.
        """
        key = self._key(email, address)
        try:
            allowed = await self._store.attempt(
                key,
                self._policy.max_attempts,
                self._policy.lock_seconds,
                self._policy.idle_seconds,
            )
        except LoginFailureStoreUnavailable as error:
            _warn_unavailable("admit", error)
            return LockoutTicket(key=key, counted=False)
        if not allowed:
            raise LoginLockedError
        return LockoutTicket(key=key, counted=True)

    async def succeeded(self, ticket: LockoutTicket) -> None:
        """Clear the count after a successful sign-in; never raises.

        Side effects:
            Deletes the count when ``ticket.counted``; when the store is unavailable,
            writes ``WARNING loginLockout=unavailable step=succeeded excType=…`` instead.
        """
        if not ticket.counted:
            return
        try:
            await self._store.clear(ticket.key)
        except LoginFailureStoreUnavailable as error:
            _warn_unavailable("succeeded", error)

    def _key(self, email: str, address: str) -> str:
        message = f"{fold_email(email)}\n{address}".encode()
        return KEY_PREFIX + hmac.new(self._key_bytes, message, hashlib.sha256).hexdigest()


def _warn_unavailable(step: str, error: LoginFailureStoreUnavailable) -> None:
    cause = error.cause_type
    _log.warning(
        "loginLockout=unavailable step=%s excType=%s",
        step,
        f"{cause.__module__}.{cause.__qualname__}",
    )


def create_login_failure_store(settings: Settings) -> RedisLoginFailureStore:
    """Build the production store on database 2 of ``REDIS_URL``; opens no connection."""
    return RedisLoginFailureStore.from_url(settings.lockout_redis_url())


def get_login_lockout_service(request: Request) -> LoginLockoutService:
    """FastAPI dependency: the lockout over ``app.state.login_failure_store`` and its key."""
    state = request.app.state
    return LoginLockoutService(state.login_failure_store, state.token_keys.lockout)
