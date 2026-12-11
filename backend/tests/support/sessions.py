"""A real ``SessionService`` whose revocation fails, by composition (issue #1017).

The account services cannot be subclassed, so a test that needs a revocation to fail
wraps a real ``SessionService`` instead: the chosen revocation methods raise the given
error before revoking anything, and every other attribute is the real service's. Hand it
to a service as ``cast(SessionService, FailingRevocation(...))``.
"""

from collections.abc import Iterable
from typing import Any

from app.modules.account.service import SessionService

__all__ = ["FailingRevocation"]


class FailingRevocation:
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

    def __getattr__(self, name: str) -> Any:
        if name in self._failing:
            return self._fail
        return getattr(self._real, name)

    async def _fail(self, *_args: object, **_kwargs: object) -> int:
        raise self._error
