"""A real ``SessionService`` whose revocation fails, by composition (issue #1017).

The account services cannot be subclassed, so a test that needs a revocation to fail
wraps a real ``SessionService`` instead: the chosen revocation methods raise the given
error before revoking anything, and the rest go to the real service. The double names
``GoogleSignInSessions`` as its base and writes each of its three methods out, so a change
to the protocol fails the type check here; hand it to a service as its ``sessions``.
"""

import uuid
from collections.abc import Iterable
from datetime import datetime

from app.modules.account.repository import LockedAccount
from app.modules.account.service import (
    GoogleSignInSessions,
    IssuedSession,
    SessionService,
    SourceInfo,
)

__all__ = ["FailingRevocation"]


class FailingRevocation(GoogleSignInSessions):
    """Delegate to ``real``, except that the named revocations raise ``error``.

    Args:
        real: The real session service every other call goes to.
        error: Raised by each failing method, before anything is revoked.
        failing: The methods that fail; ``revoke_all`` unless given.
    """

    def __init__(
        self,
        real: SessionService,
        error: BaseException,
        failing: Iterable[str] = ("revoke_all",),
    ) -> None:
        self._real = real
        self._error = error
        self._failing = frozenset(failing)

    async def start(
        self, account: LockedAccount, source: SourceInfo, now: datetime
    ) -> IssuedSession:
        """Start the session on the real service; starting never fails here."""
        return await self._real.start(account, source, now)

    async def revoke_all(self, account: LockedAccount, now: datetime) -> int:
        """Raise ``error`` if ``revoke_all`` is failing, else revoke on the real service."""
        if "revoke_all" in self._failing:
            raise self._error
        return await self._real.revoke_all(account, now)

    async def revoke_others(
        self, account: LockedAccount, keep_session_id: uuid.UUID, now: datetime
    ) -> int:
        """Raise ``error`` if ``revoke_others`` is failing, else revoke on the real service."""
        if "revoke_others" in self._failing:
            raise self._error
        return await self._real.revoke_others(account, keep_session_id, now)
