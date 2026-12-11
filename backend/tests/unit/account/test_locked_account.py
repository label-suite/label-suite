"""``LockedAccount`` cannot be forged and ``ensure_held`` checks forgery before staleness.

Only what needs no minting stays here, without a database: a hand-built
``LockedAccount`` is refused, the value is immutable, ``ensure_held`` refuses a forged
value before it looks at the transaction, and the gates and row locks cannot be
subclassed. Whether a minted value goes stale is shown on both databases in
``tests/integration/account/test_account_write_gate_runtime.py``.
"""

from typing import Any, cast

import pytest

from app.modules.account.models import User
from app.modules.account.repository import (
    ForgedAccountLockError,
    LockedAccount,
    ensure_held,
)
from app.modules.account.repository.account_lock import AccountRowLock, SyncAccountRowLock
from app.modules.account.service.account_gate import AccountWriteGate, SyncAccountWriteGate

SEALED: tuple[type, ...] = (
    AccountWriteGate,
    SyncAccountWriteGate,
    AccountRowLock,
    SyncAccountRowLock,
)


def test_a_hand_built_locked_account_is_refused() -> None:
    with pytest.raises(ForgedAccountLockError):
        LockedAccount(object(), user=User(), session=cast(Any, None), transaction=cast(Any, None))


def test_a_locked_account_rejects_every_attribute_change() -> None:
    forged = object.__new__(LockedAccount)

    with pytest.raises(AttributeError):
        forged.user = cast(Any, None)
    with pytest.raises(AttributeError):
        forged.anything = 1  # type: ignore[attr-defined]


def test_ensure_held_refuses_a_forged_value_before_checking_the_transaction() -> None:
    session = object()
    forged = object.__new__(LockedAccount)

    with pytest.raises(ForgedAccountLockError):
        ensure_held(forged, cast(Any, session))
    with pytest.raises(ForgedAccountLockError):
        ensure_held(cast(Any, object()), cast(Any, session))


@pytest.mark.parametrize("cls", SEALED, ids=[c.__name__ for c in SEALED])
def test_the_gates_and_row_locks_cannot_be_subclassed(cls: type) -> None:
    with pytest.raises(TypeError):
        type("Wrapped", (cls,), {})
