"""Only the account write gate mints a ``LockedAccount`` (issue #1017, ruling 12; both tiers).

The row locks hand out a plain ``User``; a ``LockedAccount`` needs the seal that
``account_gate`` claimed when it was imported, so one built elsewhere fails before any
statement. ``ensure_held`` checks the type and the seal first, so the row lock's
``User``, an account id or a subclass instance never reaches the database. The seal
can be claimed only once and a gate that refuses mints nothing. The gates build the real
row lock themselves and take no other lock; a test may only pause it at the three fixed
points, and a pause that ends the transaction is refused.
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
    StaleAccountLockError,
    ensure_held,
)
from app.modules.account.repository.account_lock import AccountRowLock, LockPoint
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


def _kind(statement: str) -> str | None:
    flat = " ".join(statement.split())
    if flat.startswith("UPDATE users SET updated_at=users.updated_at WHERE users.role"):
        return "lock admins"
    if flat.startswith("UPDATE users SET updated_at=users.updated_at WHERE users.id"):
        return "lock target"
    if flat.startswith("SELECT") and " FROM users " in f"{flat} ":
        return "reread"
    if flat.split(" ", 1)[0].upper() in {"INSERT", "UPDATE", "DELETE"}:
        return "write"
    return None


def _trace(statements: list[str], points: list[str]) -> list[str]:
    return [kind for kind in (_kind(s) if s not in points else s for s in statements) if kind]


@pytest.mark.parametrize("admins", [False, True])
async def test_pause_points_run_around_the_real_lock_and_the_re_read_comes_last(
    account_db: AsyncSession, gate_db: AsyncSession, statements: list[str], admins: bool
) -> None:
    user = await add_user(account_db)
    points: list[str] = []
    seen: list[uuid.UUID] = []

    async def pause(point: LockPoint, user_id: uuid.UUID) -> Any:
        points.append(point)
        statements.append(point)
        seen.append(user_id)
        return object()

    statements.clear()
    account = await AccountWriteGate(gate_db, pause=pause).enter(
        user.id, AccountRequirement(state="exists"), with_active_admins=admins
    )

    head = ["before_admins", "lock admins"] if admins else []
    assert _trace(statements, points) == [
        *head,
        "before_target",
        "lock target",
        "target_locked",
        "reread",
    ]
    assert seen == [user.id] * len(points)
    assert type(account) is LockedAccount and account.id == user.id
    assert account.user is await gate_db.get(User, user.id)


async def test_the_sync_gate_pauses_at_the_same_points(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    user = await add_user(account_db)
    points: list[str] = []
    engine = create_sync_engine(make_test_database_settings(tmp_path))
    try:
        with Session(engine) as db:
            seen: list[str] = []

            def record(_conn: Any, _cursor: Any, statement: str, *_args: Any) -> None:
                seen.append(statement)

            def pause(point: LockPoint, user_id: uuid.UUID) -> Any:
                points.append(point)
                seen.append(point)
                return object()

            event.listen(engine, "before_cursor_execute", record)
            account = SyncAccountWriteGate(db, pause=pause).enter(
                user.id, AccountRequirement(state="exists")
            )
            event.remove(engine, "before_cursor_execute", record)
            assert _trace(seen, points) == [
                "before_target",
                "lock target",
                "target_locked",
                "reread",
            ]
            assert type(account) is LockedAccount and account.id == user.id
            db.rollback()
    finally:
        engine.dispose()


@pytest.mark.parametrize("end", ["commit", "rollback"])
async def test_ending_the_transaction_while_paused_mints_nothing(
    account_db: AsyncSession, gate_db: AsyncSession, statements: list[str], end: str
) -> None:
    user = await add_user(account_db)

    async def pause(point: LockPoint, _user_id: uuid.UUID) -> None:
        if point == "target_locked":
            await getattr(gate_db, end)()
            statements.append("ended")

    statements.clear()
    with pytest.raises(RuntimeError, match="account_lock_released_during_pause"):
        await AccountWriteGate(gate_db, pause=pause).enter(
            user.id, AccountRequirement(state="exists")
        )

    after = statements[statements.index("ended") + 1 :]
    assert [kind for kind in map(_kind, after) if kind in {"write", "lock target"}] == []
    gc.collect()
    minted = [o for o in gc.get_objects() if type(o) is LockedAccount and o.id == user.id]
    assert minted == []


async def test_the_sync_gate_refuses_a_transaction_ended_while_paused(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    user = await add_user(account_db)
    engine = create_sync_engine(make_test_database_settings(tmp_path))
    try:
        with Session(engine) as db:

            def pause(point: LockPoint, _user_id: uuid.UUID) -> None:
                if point == "target_locked":
                    db.commit()

            with pytest.raises(RuntimeError, match="account_lock_released_during_pause"):
                SyncAccountWriteGate(db, pause=pause).enter(
                    user.id, AccountRequirement(state="exists")
                )
    finally:
        engine.dispose()


async def test_an_exception_raised_while_paused_propagates_unchanged(
    account_db: AsyncSession, gate_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    boom = ValueError("boom")

    async def pause(point: LockPoint, _user_id: uuid.UUID) -> None:
        if point == "before_target":
            raise boom

    with pytest.raises(ValueError) as raised:
        await AccountWriteGate(gate_db, pause=pause).enter(
            user.id, AccountRequirement(state="exists")
        )
    assert raised.value is boom


async def test_the_gates_take_no_lock_argument(
    gate_db: AsyncSession, statements: list[str], tmp_path: Path
) -> None:
    lock = AccountRowLock(gate_db)
    with pytest.raises(TypeError):
        AccountWriteGate(gate_db, **cast(Any, {"lock": lock}))
    engine = create_sync_engine(make_test_database_settings(tmp_path))
    try:
        with Session(engine) as db:
            with pytest.raises(TypeError):
                SyncAccountWriteGate(db, **cast(Any, {"lock": lock}))
    finally:
        engine.dispose()
    assert statements == []


async def test_ensure_held_reports_a_minted_value_as_stale_once_its_transaction_ends(
    account_db: AsyncSession, gate_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    account = await AccountWriteGate(gate_db).enter(user.id, AccountRequirement(state="exists"))
    await gate_db.rollback()

    with pytest.raises(StaleAccountLockError):
        ensure_held(account, gate_db)
