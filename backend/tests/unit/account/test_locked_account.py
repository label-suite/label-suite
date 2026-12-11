"""``LockedAccount`` is immutable and ``ensure_held`` checks forgery before staleness.

A gate double's ``StandIn`` is refused by a real repository write the same way.
"""

import uuid
from typing import Any, cast

import pytest

from app.modules.account.models import User
from app.modules.account.repository import (
    ForgedAccountLockError,
    LockedAccount,
    StaleAccountLockError,
    UserRepository,
    ensure_held,
)
from app.modules.account.service.account_gate import AccountRequirement, AccountWriteGate
from tests.support.locked import StandIn


class _Transaction:
    parent = None

    def __init__(self) -> None:
        self.is_active = False


class _Result:
    """What the real row lock reads back: one locked row, then the account."""

    rowcount = 1

    def __init__(self, user: User | None) -> None:
        self._user = user

    def scalar_one(self) -> User | None:
        return self._user


class _Session:
    def __init__(self, user: User | None = None) -> None:
        self.transaction = _Transaction()
        self._user = user

    async def execute(self, _statement: object) -> _Result:
        return _Result(self._user)

    def get_nested_transaction(self) -> None:
        return None

    def get_transaction(self) -> _Transaction:
        return self.transaction


@pytest.fixture
async def minted() -> LockedAccount:
    """A ``LockedAccount`` minted by the real gate over a transaction that has since ended."""
    user = User(id=uuid.uuid4())
    session = _Session(user)
    session.transaction.is_active = True
    account = await AccountWriteGate(cast(Any, session)).enter(
        user.id, AccountRequirement(state="exists")
    )
    session.transaction.is_active = False
    return account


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


async def test_a_real_repository_write_refuses_a_gate_double_s_stand_in() -> None:
    session = _Session()
    stand_in = StandIn(User(id=uuid.uuid4(), credential_version=3))

    with pytest.raises(ForgedAccountLockError):
        await UserRepository(cast(Any, session)).set_password(
            cast(Any, stand_in), "hash", bump=True
        )
    assert stand_in.user.credential_version == 3
