"""The current-password attempt limit of one login session (system-design D10).

Changing the password and starting a Google link both ask for the current password
when the account has one, and share one count per login session: ten wrong answers in
a row, then thirty minutes in which both are refused even with the right password. A
right answer clears the count. The count lives in the same store and Lua script as the
sign-in lockout, under its own prefix and its own HMAC key, so the two never meet; it
never locks the account and never counts toward the sign-in lockout (spec 01-04 Q15).

The count key is ``reauth-limit:v1:`` plus ``HMAC-SHA256(TokenKeys.reauth_limit, session
ID)`` in hex, so the store holds no session or account identifier. When the store cannot
be reached the check goes on uncounted and one ``WARNING`` line is written, carrying
neither the key, the account, the session nor the store's address.
"""

import hashlib
import hmac
import logging
from datetime import timedelta

from fastapi import Request

from app.core.auth import Principal
from app.core.passwords import PasswordHasher
from app.modules.account.repository.login_failures import LoginFailureStoreUnavailable
from app.modules.account.service.errors import CurrentPasswordInvalidError, ReauthLimitedError
from app.modules.account.service.lockout import LoginFailureStore, LoginLockoutPolicy

__all__ = [
    "KEY_PREFIX",
    "REAUTH_LIMIT_POLICY",
    "ReauthLimitService",
    "get_reauth_limit_service",
]

KEY_PREFIX = "reauth-limit:v1:"
"""The prefix of every count key; the version changes if the key's input ever does."""

REAUTH_LIMIT_POLICY = LoginLockoutPolicy(
    max_attempts=10, lock_duration=timedelta(minutes=30), idle_reset=timedelta(days=30)
)
"""Ten attempts, a 30-minute pause, 30 idle days (spec 01-04 Q38).

A business rule, not a deployment option, so not an environment variable; its own
instance, so a change to the sign-in lockout's defaults does not move it.
"""

_log = logging.getLogger(__name__)


class ReauthLimitService:
    """Checks the current password of a signed-in caller under the per-session limit.

    Args:
        store: Where the counts live; the same store as the sign-in lockout.
        key: ``TokenKeys.reauth_limit``, the HMAC key of the count keys.
        hasher: Verifies the password in a worker thread.
        policy: The limit; ``REAUTH_LIMIT_POLICY`` unless a test passes another.
    """

    def __init__(
        self,
        store: LoginFailureStore,
        key: bytes,
        hasher: PasswordHasher,
        *,
        policy: LoginLockoutPolicy = REAUTH_LIMIT_POLICY,
    ) -> None:
        self._store = store
        self._key_bytes = key
        self._hasher = hasher
        self._policy = policy

    async def verify_current_password(
        self, principal: Principal, hashed_password: str, supplied: str | None
    ) -> None:
        """Count this attempt for the caller's session, then check ``supplied``.

        Args:
            principal: The caller; only ``session_id`` is used, as the count's key.
            hashed_password: The account's stored local password hash.
            supplied: The current password as typed; ``None`` counts as wrong.

        Raises:
            ReauthLimitedError: The session already has ten wrong answers within the
                last 30 minutes; the password was not checked and nothing was counted.
            CurrentPasswordInvalidError: The password is missing or wrong; the attempt
                stays counted.

        Side effects:
            Counts one attempt in the store and clears the count when the password is
            right. When the store is unavailable, counts nothing, checks the password
            anyway and writes ``WARNING reauthLimit=unavailable step=admit excType=…``,
            and a ``step=succeeded`` line when the clear after a right password fails.
        """
        key = self._key(principal)
        await self._admit(key)
        if not await self._hasher.verify(hashed_password, supplied or ""):
            raise CurrentPasswordInvalidError
        await self._clear(key)

    async def _admit(self, key: str) -> None:
        try:
            allowed = await self._store.attempt(
                key,
                self._policy.max_attempts,
                self._policy.lock_seconds,
                self._policy.idle_seconds,
            )
        except LoginFailureStoreUnavailable as error:
            _warn_unavailable("admit", error)
            return
        if not allowed:
            raise ReauthLimitedError

    async def _clear(self, key: str) -> None:
        try:
            await self._store.clear(key)
        except LoginFailureStoreUnavailable as error:
            _warn_unavailable("succeeded", error)

    def _key(self, principal: Principal) -> str:
        message = str(principal.session_id).encode()
        return KEY_PREFIX + hmac.new(self._key_bytes, message, hashlib.sha256).hexdigest()


def _warn_unavailable(step: str, error: LoginFailureStoreUnavailable) -> None:
    cause = error.cause_type
    _log.warning(
        "reauthLimit=unavailable step=%s excType=%s",
        step,
        f"{cause.__module__}.{cause.__qualname__}",
    )


def get_reauth_limit_service(request: Request) -> ReauthLimitService:
    """FastAPI dependency: the limit over ``app.state.reauth_attempt_store`` and its key."""
    state = request.app.state
    return ReauthLimitService(
        state.reauth_attempt_store, state.token_keys.reauth_limit, PasswordHasher()
    )
