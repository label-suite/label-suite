"""Only the account write gate mints a ``LockedAccount`` (issue #1017, ruling 12; both tiers).

The row locks hand out a plain ``User``; a ``LockedAccount`` needs the seal that
``account_gate`` claimed when it was imported, so one built elsewhere fails before any
statement. ``ensure_held`` checks the type and the seal first, so the row lock's
``User``, an account id or a subclass instance never reaches the database. The seal
can be claimed only once, an injected lock must use the gate's own session, and a gate
that refuses mints nothing.
"""

import gc
import uuid
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Any, cast

import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import Session

from app.core.db import create_sync_engine
from app.modules.account.models import User
from app.modules.account.repository import (
    ForgedAccountLockError,
    LockedAccount,
    NotificationPreferenceRepository,
)
from app.modules.account.repository.account_lock import AccountRowLock, SyncAccountRowLock
from app.modules.account.repository.locked_account import claim_minting_seal
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    SyncAccountWriteGate,
)
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user

pytestmark = pytest.mark.integration


@pytest.fixture
async def gate_db(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> AsyncIterator[AsyncSession]:
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session
        await session.rollback()


@pytest.fixture
def statements(migrated_engine: AsyncEngine) -> Iterator[list[str]]:
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_args: Any) -> None:
        seen.append(statement)

    event.listen(migrated_engine.sync_engine, "before_cursor_execute", record)
    yield seen
    event.remove(migrated_engine.sync_engine, "before_cursor_execute", record)


class _Subclass(LockedAccount):
    __slots__ = ()


async def test_a_locked_account_built_without_the_seal_is_refused(
    account_db: AsyncSession, gate_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    transaction = cast(Any, None)

    with pytest.raises(ForgedAccountLockError):
        LockedAccount(object(), user=user, session=gate_db, transaction=transaction)
    with pytest.raises(TypeError):
        LockedAccount(user=user, session=gate_db, transaction=transaction)  # type: ignore[call-arg]


async def test_the_row_lock_s_user_an_id_and_a_subclass_never_reach_the_database(
    account_db: AsyncSession, gate_db: AsyncSession, statements: list[str]
) -> None:
    user = await add_user(account_db)
    locked_user = await AccountRowLock(gate_db).acquire(user.id)
    assert isinstance(locked_user, User)
    forged = object.__new__(_Subclass)
    repository = NotificationPreferenceRepository(gate_db)
    statements.clear()

    for value in (locked_user, user.id, forged):
        with pytest.raises(ForgedAccountLockError):
            await repository.replace_for_user(cast(Any, value), [])

    assert statements == []


async def test_the_seal_can_be_claimed_only_once(
    account_db: AsyncSession, gate_db: AsyncSession
) -> None:
    user = await add_user(account_db)

    with pytest.raises(RuntimeError, match="locked_account_seal_already_claimed"):
        claim_minting_seal()

    account = await AccountWriteGate(gate_db).enter(user.id, AccountRequirement(state="exists"))
    assert type(account) is LockedAccount and account.id == user.id


async def test_a_lock_on_another_session_cannot_be_injected(
    account_db: AsyncSession,
    gate_db: AsyncSession,
    migrated_engine: AsyncEngine,
    statements: list[str],
    tmp_path: Path,
) -> None:
    async with async_sessionmaker(migrated_engine)() as other:
        with pytest.raises(RuntimeError, match="account_lock_other_session"):
            AccountWriteGate(gate_db, lock=AccountRowLock(other))
    engine = create_sync_engine(make_test_database_settings(tmp_path))
    try:
        with Session(engine) as first, Session(engine) as second:
            with pytest.raises(RuntimeError, match="account_lock_other_session"):
                SyncAccountWriteGate(first, lock=SyncAccountRowLock(second))
    finally:
        engine.dispose()
    assert statements == []


async def test_a_refusing_gate_mints_no_locked_account(
    account_db: AsyncSession, gate_db: AsyncSession
) -> None:
    user = await add_user(account_db, is_active=False)

    with pytest.raises(AccountGateRefused) as refused:
        await AccountWriteGate(gate_db).enter(user.id, AccountRequirement(state="may_sign_in"))

    assert refused.value.failure == "inactive"
    gc.collect()
    minted = [o for o in gc.get_objects() if type(o) is LockedAccount and o.id == user.id]
    assert minted == []


def test_uuid_is_not_a_locked_account() -> None:
    assert not isinstance(uuid.uuid4(), LockedAccount)
