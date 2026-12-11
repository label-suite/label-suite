"""The locked account a write to an account receives, and the check that it is still held.

Only the account write gate mints a ``LockedAccount`` (issue #1017, ruling 12): building
one needs the seal that ``service/account_gate.py`` claims once at import through
``claim_minting_seal``, and the gate mints only after it locked and re-read the row and
every declared requirement held. The row locks hand out a plain ``User``. Every
repository write to an account, or to the data the account owns, takes a
``LockedAccount`` and starts with ``ensure_held``, which refuses anything the gate did
not mint (``ForgedAccountLockError``) before it checks that the write runs inside the
transaction that locked the account (``StaleAccountLockError``).

The check compares ``SessionTransaction`` objects by identity, through SQLAlchemy's
public ``Session.get_transaction``, ``Session.get_nested_transaction``,
``SessionTransaction.parent`` and ``SessionTransaction.is_active`` (backend-agent-rules
B15). A commit or a rollback ends the transaction and the session begins a new object
for its next one, so a value from an ended transaction never matches again. A savepoint
opened after the lock leaves the lock held, whether it is still open or already ended.
A lock taken inside a savepoint is accepted only while that savepoint is open: rolling
it back releases the row lock on PostgreSQL, and releasing it is not told apart from a
rollback, so both count as ended.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session, SessionTransaction

from app.modules.account.models import User

__all__ = [
    "Credentials",
    "ForeignRowError",
    "ForgedAccountLockError",
    "LockedAccount",
    "StaleAccountLockError",
    "claim_minting_seal",
    "ensure_held",
    "ensure_owned",
    "innermost_transaction",
    "still_open",
]


class StaleAccountLockError(RuntimeError):
    """A ``LockedAccount`` was used outside the session and transaction that locked it.

    A programming error, not a user-facing condition: it is not an ``AppError`` and
    surfaces as a ``500``.
    """


class ForeignRowError(RuntimeError):
    """A write that holds one account's lock was aimed at a row another account owns.

    A programming error, not a user-facing condition: it is not an ``AppError`` and
    surfaces as a ``500``.
    """


@dataclass(frozen=True)
class Credentials:
    """The account's sign-in credentials as read: what a later write re-checks.

    Attributes:
        credential_version: The account's credential version.
        hashed_password: The local password hash; ``None`` when there is none.
        google_subject: The linked Google ``sub``; ``None`` when none is linked.
    """

    credential_version: int
    hashed_password: str | None
    google_subject: str | None

    @classmethod
    def of(cls, user: User) -> "Credentials":
        """Return the credentials ``user`` holds now."""
        return cls(
            credential_version=user.credential_version,
            hashed_password=user.hashed_password,
            google_subject=user.google_subject,
        )


_seal: object | None = None
"""The one seal ``LockedAccount`` accepts; claimed once, by ``service/account_gate.py``."""


def claim_minting_seal() -> object:
    """Create and return the seal that mints ``LockedAccount``; only the first call succeeds.

    ``service/account_gate.py`` calls it once at import, so only the gate can mint. There
    is no function that reads the seal back.

    Raises:
        RuntimeError: The seal was already claimed.
    """
    global _seal
    if _seal is not None:
        raise RuntimeError("locked_account_seal_already_claimed")
    _seal = object()
    return _seal


class ForgedAccountLockError(RuntimeError):
    """A ``LockedAccount`` was built without the gate's seal, or something else was passed.

    A programming error, not a user-facing condition: it surfaces as a ``500``.
    """


class LockedAccount:
    """An account whose ``users`` row is locked by the current transaction.

    Minted only by the account write gate, after it locked and re-read the row and every
    declared requirement held; building one needs the seal the gate claimed. Valid only
    on ``session`` and only while ``transaction`` is open: it does not cross requests,
    threads or Celery task arguments. Immutable once built.

    Args:
        seal: The gate's seal; anything else raises ``ForgedAccountLockError``.
        user: The account's row, re-read inside the lock.
        session: The async or sync session that took the lock.
        transaction: The innermost transaction open when the lock was taken.

    Raises:
        ForgedAccountLockError: ``seal`` is not the claimed seal (or none was claimed).
    """

    __slots__ = ("_seal", "session", "transaction", "user")

    _seal: object
    user: User
    session: AsyncSession | Session
    transaction: SessionTransaction

    def __init__(
        self,
        seal: object,
        *,
        user: User,
        session: AsyncSession | Session,
        transaction: SessionTransaction,
    ) -> None:
        if _seal is None or seal is not _seal:
            raise ForgedAccountLockError("locked_account_without_seal")
        object.__setattr__(self, "_seal", seal)
        object.__setattr__(self, "user", user)
        object.__setattr__(self, "session", session)
        object.__setattr__(self, "transaction", transaction)

    @property
    def id(self) -> uuid.UUID:
        """The account's identifier."""
        return self.user.id

    def __setattr__(self, name: str, value: object) -> None:
        """Refuse every change: a ``LockedAccount`` is immutable once built."""
        raise AttributeError("LockedAccount is immutable")


def _sync_session(session: AsyncSession | Session) -> Session:
    return session.sync_session if isinstance(session, AsyncSession) else session


def innermost_transaction(session: AsyncSession | Session) -> SessionTransaction | None:
    """Return the innermost transaction ``session`` has open, or ``None`` when none is.

    The open savepoint when there is one, otherwise the root transaction.

    Args:
        session: The async or sync session to inspect; nothing is begun.
    """
    sync = _sync_session(session)
    return sync.get_nested_transaction() or sync.get_transaction()


def still_open(session: AsyncSession | Session, transaction: SessionTransaction) -> bool:
    """Return whether ``transaction`` is still open on ``session``.

    True when ``transaction`` is the innermost transaction ``session`` has open, or one
    that encloses it, and it is still active; a commit or rollback of it (or of a
    transaction enclosing it) makes this false.

    Args:
        session: The async or sync session to inspect; nothing is begun.
        transaction: The transaction recorded earlier on ``session``.
    """
    current = innermost_transaction(session)
    while current is not None and current is not transaction:
        current = current.parent
    return current is not None and current.is_active


def ensure_held(account: LockedAccount, session: AsyncSession | Session) -> None:
    """Confirm ``account`` was locked on ``session`` by a transaction still open.

    Every repository write that receives a ``LockedAccount`` calls this first, before
    it runs any statement.

    Args:
        account: The locked account the write received.
        session: The session the write is about to use.

    Raises:
        ForgedAccountLockError: ``account`` is not a ``LockedAccount`` the gate minted
            (another type, a subclass, or one without the seal).
        StaleAccountLockError: ``session`` is not the session that took the lock, or
            the transaction that took it (or an enclosing one) has ended.
    """
    if type(account) is not LockedAccount:
        raise ForgedAccountLockError("not_a_locked_account")
    if _seal is None or getattr(account, "_seal", None) is not _seal:
        raise ForgedAccountLockError("locked_account_without_seal")
    if account.session is not session:
        raise StaleAccountLockError("locked_account_other_session")
    if not still_open(session, account.transaction):
        raise StaleAccountLockError("locked_account_transaction_ended")


def ensure_owned(account: LockedAccount, owner_id: uuid.UUID | None) -> None:
    """Confirm a row about to be written belongs to ``account``.

    Args:
        account: The locked account the write received.
        owner_id: The account the row names (its ``user_id``, or its session's);
            ``None`` when no owner was found, which is refused too.

    Raises:
        ForeignRowError: The row names another account.
    """
    if owner_id != account.id:
        raise ForeignRowError("row_owned_by_another_account")
