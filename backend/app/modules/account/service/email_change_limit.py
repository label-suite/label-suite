"""The per-account limit on changing the Email (email-change system-design D10, T2).

Submitting a new Email and resending its verification mail count together: five per
account in a fixed one-hour window that starts at the first counted change. A change at
the limit is refused with ``EmailChangeLimitedError`` and is not counted. The count
lives in the same store as the sign-in lockout and the current-password attempts, under
its own prefix and its own HMAC key, through the store's fixed-window ``hit`` rather
than ``attempt``, whose TTL restarts on every attempt.

The count key is ``email-change-limit:v1:`` plus ``HMAC-SHA256(TokenKeys.email_change_limit,
account ID)`` in hex, so the store holds no account identifier. When the store cannot be
reached the change goes on uncounted and one ``WARNING`` line is written, carrying
neither the key, the account nor the store's address (ADR-004 D7).
"""

import hashlib
import hmac
import logging
import uuid
from dataclasses import dataclass
from typing import Final, Protocol

from fastapi import Request

from app.modules.account.repository.login_failures import LoginFailureStoreUnavailable
from app.modules.account.service.errors import EmailChangeLimitedError

__all__ = [
    "EMAIL_CHANGE_LIMIT",
    "KEY_PREFIX",
    "EmailChangeLimitService",
    "WindowCounterStore",
    "WindowLimit",
    "get_email_change_limit_service",
]

KEY_PREFIX: Final = "email-change-limit:v1:"
"""The prefix of every count key; the version changes if the key's input ever does."""

_log = logging.getLogger(__name__)


@dataclass(frozen=True)
class WindowLimit:
    """How many counted actions a fixed window lets through.

    Attributes:
        limit: The number of actions let through per window.
        window_seconds: The window's length, from the first counted action.
    """

    limit: int
    window_seconds: int


EMAIL_CHANGE_LIMIT: Final = WindowLimit(limit=5, window_seconds=3600)
"""Five Email changes per account per hour (spec 01-04 Q47).

A business rule, not a deployment option, so not an environment variable.
"""


class WindowCounterStore(Protocol):
    """Where the fixed-window counts live; ``RedisLoginFailureStore`` in production.

    ``hit`` raises ``LoginFailureStoreUnavailable`` when the store cannot answer.
    """

    async def hit(self, key: str, limit: int, window_seconds: int) -> bool:
        """Count one hit unless ``key`` is at ``limit``; return whether it may go on."""
        ...


class EmailChangeLimitService:
    """Counts an account's Email changes and refuses the sixth within the hour.

    Args:
        store: Where the counts live; the same store as the sign-in lockout.
        key: ``TokenKeys.email_change_limit``, the HMAC key of the count keys.
        limit: The number of changes per window; ``EMAIL_CHANGE_LIMIT.limit`` by default.
        window_seconds: The window's length; ``EMAIL_CHANGE_LIMIT.window_seconds`` by
            default.
    """

    def __init__(
        self,
        store: WindowCounterStore,
        key: bytes,
        *,
        limit: int = EMAIL_CHANGE_LIMIT.limit,
        window_seconds: int = EMAIL_CHANGE_LIMIT.window_seconds,
    ) -> None:
        self._store = store
        self._key_bytes = key
        self._limit = limit
        self._window_seconds = window_seconds

    async def admit(self, user_id: uuid.UUID) -> None:
        """Count one Email change for ``user_id``, or refuse it at the limit.

        Args:
            user_id: The account changing its Email.

        Raises:
            EmailChangeLimitedError: The account already has ``limit`` changes in the
                current window; nothing was counted.

        Side effects:
            Counts one change in the store. When the store is unavailable, counts
            nothing, lets the change through and writes
            ``WARNING emailChangeLimit=unavailable excType=…``.
        """
        try:
            allowed = await self._store.hit(self._key(user_id), self._limit, self._window_seconds)
        except LoginFailureStoreUnavailable as error:
            cause = error.cause_type
            _log.warning(
                "emailChangeLimit=unavailable excType=%s",
                f"{cause.__module__}.{cause.__qualname__}",
            )
            return
        if not allowed:
            raise EmailChangeLimitedError

    def _key(self, user_id: uuid.UUID) -> str:
        message = str(user_id).encode()
        return KEY_PREFIX + hmac.new(self._key_bytes, message, hashlib.sha256).hexdigest()


def get_email_change_limit_service(request: Request) -> EmailChangeLimitService:
    """FastAPI dependency: the limit over ``app.state.email_change_limit_store`` and its key."""
    state = request.app.state
    return EmailChangeLimitService(
        state.email_change_limit_store, state.token_keys.email_change_limit
    )
