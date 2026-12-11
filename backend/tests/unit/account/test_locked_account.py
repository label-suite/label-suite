"""``LockedAccount`` is immutable and ``ensure_held`` checks forgery before staleness."""

import uuid
from typing import Any, cast

import pytest

from app.modules.account.models import User
from app.modules.account.repository import (
    ForgedAccountLockError,
    LockedAccount,
    StaleAccountLockError,
    ensure_held,
)
from app.modules.account.service.account_gate import AccountRequirement, AccountWriteGate


class _Transaction:
    parent = None
    is_active = False


class _Session:
    def __init__(self) -> None:
        self.transaction = _Transaction()

    def get_nested_transaction(self) -> None:
        return None

    def get_transaction(self) -> _Transaction:
        return self.transaction


class _Lock:
    """A row lock stand-in that hands back one ``User`` on the fake session."""

    def __init__(self, session: _Session, user: User) -> None:
        self.session = session
        self._user = user

    async def acquire(self, user_id: uuid.UUID) -> User:
        return self._user


@pytest.fixture
async def minted() -> LockedAccount:
    """A ``LockedAccount`` minted by the real gate over a transaction that has ended."""
    session = _Session()
    user = User(id=uuid.uuid4())
    gate = AccountWriteGate(cast(Any, session), lock=cast(Any, _Lock(session, user)))
    return await gate.enter(user.id, AccountRequirement(state="exists"))


def test_a_locked_account_rejects_every_attribute_change() -> None:
    forged = object.__new__(LockedAccount)

    with pytest.raises(AttributeError):
        forged.user = cast(Any, None)
    with pytest.raises(AttributeError):
        forged.anything = 1  # type: ignore[attr-defined]


def test_ensure_held_refuses_a_forged_value_before_checking_the_transaction() -> None:
    session = _Session()
    forged = object.__new__(LockedAccount)

    with pytest.raises(ForgedAccountLockError):
        ensure_held(forged, cast(Any, session))
    with pytest.raises(ForgedAccountLockError):
        ensure_held(cast(Any, object()), cast(Any, session))


def test_ensure_held_reports_a_stale_value_as_stale(minted: LockedAccount) -> None:
    with pytest.raises(StaleAccountLockError):
        ensure_held(minted, minted.session)
