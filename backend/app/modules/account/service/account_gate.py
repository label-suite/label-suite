"""The account write gate: lock the account, re-read it, then check what the action needs.

Every write to an existing account, or to the data the account owns, enters here first
(issue #1017, design D2). ``enter`` always does three things: lock the ``users`` row,
re-read it inside the lock, and confirm it exists. Everything else is what the action
declares in an ``AccountRequirement``, compared in a fixed order so that the caller's
error mapping is stable: ``missing`` -> ``deleted`` -> ``inactive`` ->
``credentials_changed`` -> ``email_changed``. The first one that fails raises
``AccountGateRefused``.

The gate only reports. It never commits or rolls back and never chooses an HTTP error:
the service that owns the transaction rolls back and maps ``failure`` to its own error.
A lock conflict (SQLite busy, PostgreSQL serialization failure) propagates unchanged
for the caller's ``is_write_conflict``. ``AccountGateRefused`` is not an ``AppError``,
so a path that forgets to map it answers ``500`` instead of some unrelated error code.

Only the gate mints a ``LockedAccount`` (ruling 12): it claims the seal at import, the
row lock hands it a plain ``User``, and the account is minted only after every declared
requirement held, so a refusal leaves nothing behind. The gates always build the real
row lock themselves; a test can only pause it at its fixed points (``pause``). The account
services build their gate themselves too and take none from outside, so the requirement
written at each ``enter`` call is the one checked. Neither gate can be subclassed,
``__slots__`` keeps a method from being replaced on an instance, and a gate's ``_lock`` is
bound once. The ``sealed_service`` decorator does the same for the account services: none can be
subclassed, and a service's ``_gate`` is bound once, in its own ``__init__``.

Not exported from ``service/__init__.py``: it is internal to the account module.
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, cast, final

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.modules.account.models import User
from app.modules.account.repository import Credentials, LockedAccount
from app.modules.account.repository.account_lock import (
    AccountRowLock,
    AsyncLockPause,
    SyncAccountRowLock,
    SyncLockPause,
)
from app.modules.account.repository.locked_account import (
    claim_minting_seal,
    innermost_transaction,
)

__all__ = [
    "AccountGateRefused",
    "AccountRequirement",
    "AccountState",
    "AccountWriteGate",
    "AsyncLockPause",
    "GateFailure",
    "SyncAccountWriteGate",
    "SyncLockPause",
    "may_sign_in",
    "sealed_service",
]

AccountState = Literal["may_sign_in", "not_deleted", "exists"]
"""The account state an action needs: able to sign in, not deleted, or merely present."""

GateFailure = Literal["missing", "deleted", "inactive", "credentials_changed", "email_changed"]
"""Why the gate refused: the first declared requirement that no longer holds."""


def may_sign_in(user: User) -> bool:
    """Return whether the account may sign in at all: active and never anonymised."""
    return user.is_active and user.anonymized_at is None


@dataclass(frozen=True)
class AccountRequirement:
    """What an action needs of the account, re-checked inside the lock.

    Attributes:
        state: ``may_sign_in`` (active and not deleted), ``not_deleted``, or ``exists``
            (a deleted account still passes).
        credentials: When set, the credential version, password hash and Google link
            must all still equal these.
        email: When set, the account's Email must still equal it.
    """

    state: AccountState
    credentials: Credentials | None = None
    email: str | None = None


class AccountGateRefused(Exception):
    """The account no longer meets the requirement the action declared.

    Args:
        failure: The first requirement that does not hold.
    """

    def __init__(self, failure: GateFailure) -> None:
        super().__init__(failure)
        self.failure: GateFailure = failure


def _check_requirement(user: User | None, requirement: AccountRequirement) -> None:
    """Compare an account against ``requirement`` in the fixed order.

    A pure check with no statement and no side effect; the gates run it on the account
    they re-read inside the lock. Private: only the gates compare requirements.

    Args:
        user: The account, or ``None`` when no such row exists.
        requirement: What the action needs of the account.

    Raises:
        AccountGateRefused: The first requirement that does not hold, in the order
            ``missing`` -> ``deleted`` -> ``inactive`` -> ``credentials_changed`` ->
            ``email_changed``.
    """
    if user is None:
        raise AccountGateRefused("missing")
    if requirement.state != "exists" and user.anonymized_at is not None:
        raise AccountGateRefused("deleted")
    if requirement.state == "may_sign_in" and not user.is_active:
        raise AccountGateRefused("inactive")
    if requirement.credentials is not None and Credentials.of(user) != requirement.credentials:
        raise AccountGateRefused("credentials_changed")
    if requirement.email is not None and user.email != requirement.email:
        raise AccountGateRefused("email_changed")


def _refuse_subclass(cls: type, /, **kwargs: object) -> None:
    raise TypeError("account_service_is_final")


def sealed_service[C: type](cls: C) -> C:
    """Seal an account service: no subclass, and its ``_gate`` is bound only once.

    Applies ``typing.final``, makes defining a subclass raise
    ``TypeError("account_service_is_final")``, makes a second assignment to ``_gate``
    raise ``AttributeError("account_gate_already_bound")`` and deleting it raise
    ``AttributeError("account_gate_not_removable")``; other attributes are set and
    deleted as usual. A class that defines ``_gate`` itself is refused here, so the
    instance's gate is the only one there is. A subclass could otherwise call
    ``super().__init__()`` and swap the gate.

    Raises:
        TypeError: ``cls`` defines a ``_gate`` class attribute
            (``account_gate_class_attribute``).

    Args:
        cls: The service class, decorated where it is defined.

    Returns:
        The same class, sealed.
    """
    if "_gate" in vars(cls):
        raise TypeError("account_gate_class_attribute")
    assign = cast(Callable[[object, str, object], None], cls.__setattr__)
    remove = cast(Callable[[object, str], None], cls.__delattr__)

    def bind_once(self: object, name: str, value: object) -> None:
        if name == "_gate" and hasattr(self, "_gate"):
            raise AttributeError("account_gate_already_bound")
        assign(self, name, value)

    def keep_gate(self: object, name: str) -> None:
        if name == "_gate":
            raise AttributeError("account_gate_not_removable")
        remove(self, name)

    type.__setattr__(cls, "__init_subclass__", classmethod(_refuse_subclass))
    type.__setattr__(cls, "__setattr__", bind_once)
    type.__setattr__(cls, "__delattr__", keep_gate)
    return final(cls)


_SEAL = claim_minting_seal()
"""The seal that mints ``LockedAccount``; claimed here once, at import (ruling 12)."""


def _mint(
    user: User | None,
    user_id: uuid.UUID,
    requirement: AccountRequirement,
    session: AsyncSession | Session,
) -> LockedAccount:
    """Check the re-read ``user`` against ``requirement`` and only then mint the account.

    Raises:
        AccountGateRefused: A requirement does not hold; nothing is minted.
        RuntimeError: The lock handed back another account, or no transaction is open.
    """
    _check_requirement(user, requirement)
    if user is None or user.id != user_id:
        raise RuntimeError("account_lock_other_account")
    transaction = innermost_transaction(session)
    if transaction is None:
        raise RuntimeError("account_lock_without_transaction")
    return LockedAccount(_SEAL, user=user, session=session, transaction=transaction)


class AccountWriteGate:
    """The async gate, for writes made through an API request's session.

    Args:
        session: The async session whose transaction the calling service owns.
        pause: A test hook the real row lock awaits at its fixed points
            (testing-agent-rules T6); ``None`` in production. It cannot replace the lock.
    """

    __slots__ = ("_lock", "_session")

    def __init_subclass__(cls, **kwargs: object) -> None:
        """Refuse every subclass: a subclass could override the lock or the checks."""
        raise TypeError("account_write_gate_is_final")

    def __init__(self, session: AsyncSession, *, pause: AsyncLockPause | None = None) -> None:
        self._session = session
        self._lock = AccountRowLock(session, pause=pause)

    def __setattr__(self, name: str, value: object) -> None:
        """Bind ``_lock`` once, at construction; a second assignment is refused."""
        if name == "_lock" and hasattr(self, "_lock"):
            raise AttributeError("account_gate_lock_already_bound")
        super().__setattr__(name, value)

    def __delattr__(self, name: str) -> None:
        """Refuse deleting ``_lock``; the gate keeps the lock it was built with."""
        if name == "_lock":
            raise AttributeError("account_gate_lock_not_removable")
        super().__delattr__(name)

    async def enter(
        self,
        user_id: uuid.UUID,
        requirement: AccountRequirement,
        *,
        with_active_admins: bool = False,
    ) -> LockedAccount:
        """Lock the account, re-read it and check ``requirement``.

        Runs inside the caller's open transaction and leaves the account locked until
        that transaction ends; it neither commits nor rolls back.

        Args:
            user_id: The account to write.
            requirement: What the action needs of the account.
            with_active_admins: Lock every active system administrator first, for a
                demotion or a status change (system-design §鎖的順序).

        Returns:
            The locked account, valid only in the caller's current transaction.

        Raises:
            AccountGateRefused: A requirement does not hold; the caller rolls back.
        """
        if with_active_admins:
            user = await self._lock.acquire_with_active_admins(user_id)
        else:
            user = await self._lock.acquire(user_id)
        return _mint(user, user_id, requirement, self._session)


class SyncAccountWriteGate:
    """The sync gate, for the daily avatar jobs on a worker's session.

    Args:
        session: The sync session whose transaction the calling job owns.
        pause: A test hook the real row lock calls at its fixed points; ``None`` in
            production. It cannot replace the lock.
    """

    __slots__ = ("_lock", "_session")

    def __init_subclass__(cls, **kwargs: object) -> None:
        """Refuse every subclass: a subclass could override the lock or the checks."""
        raise TypeError("account_write_gate_is_final")

    def __init__(self, session: Session, *, pause: SyncLockPause | None = None) -> None:
        self._session = session
        self._lock = SyncAccountRowLock(session, pause=pause)

    def __setattr__(self, name: str, value: object) -> None:
        """Bind ``_lock`` once, at construction; a second assignment is refused."""
        if name == "_lock" and hasattr(self, "_lock"):
            raise AttributeError("account_gate_lock_already_bound")
        super().__setattr__(name, value)

    def __delattr__(self, name: str) -> None:
        """Refuse deleting ``_lock``; the gate keeps the lock it was built with."""
        if name == "_lock":
            raise AttributeError("account_gate_lock_not_removable")
        super().__delattr__(name)

    def enter(self, user_id: uuid.UUID, requirement: AccountRequirement) -> LockedAccount:
        """Lock the account, re-read it and check ``requirement``.

        Args:
            user_id: The account to write.
            requirement: What the job needs of the account.

        Returns:
            The locked account, valid only in the caller's current transaction.

        Raises:
            AccountGateRefused: A requirement does not hold; the caller rolls back.
        """
        return _mint(self._lock.acquire(user_id), user_id, requirement, self._session)
