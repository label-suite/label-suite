"""The account row lock and the lifetime of the locked account it hands out.

``AccountRowLock`` and ``SyncAccountRowLock`` are the only code that locks a ``users``
row; they re-read the row inside the lock and hand back a plain ``User``. The gate
mints the ``LockedAccount`` (ruling 12), and ``ensure_held`` accepts it only on the
session that took it and only while the
transaction that took it is still open (system-design §入口的介面, design D3). Runs on
both databases: SQLite through a file under ``tmp_path``, PostgreSQL through
``TEST_DATABASE_URL``.
"""

import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import delete, event, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import Session

from app.core.db import create_sync_engine
from app.modules.account.models import User
from app.modules.account.repository import (
    Credentials,
    LockedAccount,
    StaleAccountLockError,
    ensure_held,
)
from app.modules.account.repository.account_lock import AccountRowLock, SyncAccountRowLock
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountState,
    AccountWriteGate,
    GateFailure,
    SyncAccountWriteGate,
)
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user, reload_user

pytestmark = pytest.mark.integration


@pytest.fixture
async def gate_db(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> AsyncIterator[AsyncSession]:
    """A second session on the test database: the one that takes the lock."""
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session
        await session.rollback()


@pytest.fixture
def sync_db(account_db: AsyncSession, tmp_path: Path) -> Iterator[Session]:
    """A worker-style sync session on the same test database."""
    engine = create_sync_engine(make_test_database_settings(tmp_path))
    try:
        with Session(engine, expire_on_commit=False) as session:
            yield session
            session.rollback()
    finally:
        engine.dispose()


async def _enter(db: AsyncSession, user_id: uuid.UUID) -> LockedAccount:
    """Lock the account through the gate, the only place that mints a ``LockedAccount``."""
    return await AccountWriteGate(db).enter(user_id, AccountRequirement(state="exists"))


async def _rename(db: AsyncSession, user_id: uuid.UUID, name: str) -> None:
    await db.execute(update(User).where(User.id == user_id).values(name=name))
    await db.commit()


async def test_acquire_rereads_the_row_inside_the_lock(
    account_db: AsyncSession, gate_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    stale = await gate_db.get(User, user.id)
    assert stale is not None
    await _rename(account_db, user.id, "李大華")

    reread = await AccountRowLock(gate_db).acquire(user.id)

    assert reread is not None
    assert reread.id == user.id
    assert reread.name == "李大華"
    assert type(reread) is User


async def test_acquire_returns_none_for_an_account_that_does_not_exist(
    account_db: AsyncSession, gate_db: AsyncSession
) -> None:
    assert await AccountRowLock(gate_db).acquire(uuid.uuid4()) is None


@pytest.mark.parametrize("ending", ["commit", "rollback"])
async def test_a_locked_account_is_stale_once_its_transaction_ends(
    account_db: AsyncSession, gate_db: AsyncSession, ending: str
) -> None:
    user = await add_user(account_db)
    account = await _enter(gate_db, user.id)

    await (gate_db.commit() if ending == "commit" else gate_db.rollback())
    # A new transaction on the same session is not the one that took the lock.
    await gate_db.get(User, user.id)

    with pytest.raises(StaleAccountLockError):
        ensure_held(account, gate_db)


async def test_a_locked_account_is_refused_on_another_session(
    account_db: AsyncSession, gate_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    account = await _enter(gate_db, user.id)

    with pytest.raises(StaleAccountLockError):
        ensure_held(account, account_db)


async def test_a_savepoint_inside_the_locked_transaction_keeps_the_lock_held(
    account_db: AsyncSession, gate_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    account = await _enter(gate_db, user.id)

    savepoint = await gate_db.begin_nested()
    ensure_held(account, gate_db)
    await savepoint.rollback()
    ensure_held(account, gate_db)
    async with gate_db.begin_nested():
        ensure_held(account, gate_db)
    ensure_held(account, gate_db)


@pytest.mark.parametrize("ending", ["commit", "rollback"])
async def test_a_lock_taken_inside_a_savepoint_is_stale_once_the_savepoint_ends(
    account_db: AsyncSession, gate_db: AsyncSession, ending: str
) -> None:
    user = await add_user(account_db)
    await gate_db.get(User, user.id)
    savepoint = await gate_db.begin_nested()
    account = await _enter(gate_db, user.id)
    ensure_held(account, gate_db)

    await (savepoint.commit() if ending == "commit" else savepoint.rollback())

    with pytest.raises(StaleAccountLockError):
        ensure_held(account, gate_db)


async def test_acquire_with_active_admins_locks_the_admins_before_the_target(
    account_db: AsyncSession, gate_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    await add_user(account_db, email="admin@example.com", role="super_admin")
    target = await add_user(account_db, email="target@example.com")
    statements: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_args: Any) -> None:
        if statement.lstrip().upper().startswith("UPDATE USERS"):
            statements.append(statement)

    event.listen(migrated_engine.sync_engine, "before_cursor_execute", record)
    try:
        account = await AccountRowLock(gate_db).acquire_with_active_admins(target.id)
    finally:
        event.remove(migrated_engine.sync_engine, "before_cursor_execute", record)

    assert account is not None
    assert account.id == target.id
    assert len(statements) == 2
    assert "role" in statements[0]
    assert "role" not in statements[1]
    assert "users.id" in statements[1]


async def test_the_sync_gate_mints_a_locked_account_held_until_commit(
    account_db: AsyncSession, sync_db: Session
) -> None:
    user = await add_user(account_db)

    account = SyncAccountWriteGate(sync_db).enter(user.id, AccountRequirement(state="exists"))

    assert isinstance(account, LockedAccount)
    assert account.user.email == user.email
    ensure_held(account, sync_db)
    with pytest.raises(StaleAccountLockError):
        ensure_held(account, account_db)
    sync_db.commit()
    with pytest.raises(StaleAccountLockError):
        ensure_held(account, sync_db)


async def test_the_sync_lock_returns_none_for_an_account_that_does_not_exist(
    account_db: AsyncSession, sync_db: Session
) -> None:
    assert SyncAccountRowLock(sync_db).acquire(uuid.uuid4()) is None


# --- The write gate: lock, re-read, then compare what the action declared ---------------

SIGN_IN = AccountRequirement(state="may_sign_in")


def _sign_in_with(user: User, *, email: bool = False) -> AccountRequirement:
    """``may_sign_in`` plus the credentials (and optionally the Email) read from ``user``."""
    return AccountRequirement(
        state="may_sign_in",
        credentials=Credentials.of(user),
        email=user.email if email else None,
    )


async def _change(db: AsyncSession, user_id: uuid.UUID, **values: object) -> None:
    await db.execute(update(User).where(User.id == user_id).values(**values))
    await db.commit()


def _anonymized() -> dict[str, object]:
    return {
        "anonymized_at": datetime.now(UTC),
        "anonymized_code": "ABC234",
        "is_active": False,
    }


CHANGES: dict[str, dict[str, object]] = {
    "deleted": _anonymized(),
    "inactive": {"is_active": False},
    "version": {"credential_version": User.credential_version + 1},
    "password": {"hashed_password": "another-hash"},
    "google": {"google_subject": "google-sub-1"},
    "email": {"email": "moved@example.com"},
}


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ("deleted", "deleted"),
        ("inactive", "inactive"),
        ("version", "credentials_changed"),
        ("password", "credentials_changed"),
        ("google", "credentials_changed"),
        ("email", "email_changed"),
    ],
)
async def test_the_gate_reports_the_first_requirement_that_no_longer_holds(
    account_db: AsyncSession, gate_db: AsyncSession, change: str, expected: GateFailure
) -> None:
    user = await add_user(account_db)
    requirement = _sign_in_with(user, email=True)
    await _change(account_db, user.id, **CHANGES[change])
    before = await reload_user(account_db, user.id)

    with pytest.raises(AccountGateRefused) as refused:
        await AccountWriteGate(gate_db).enter(user.id, requirement)
    await gate_db.rollback()

    assert refused.value.failure == expected
    after = await reload_user(account_db, user.id)
    assert (after.updated_at, after.email, after.credential_version, after.is_active) == (
        before.updated_at,
        before.email,
        before.credential_version,
        before.is_active,
    )


async def test_the_gate_reports_a_missing_account(
    account_db: AsyncSession, gate_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    await account_db.execute(delete(User).where(User.id == user.id))
    await account_db.commit()

    with pytest.raises(AccountGateRefused) as refused:
        await AccountWriteGate(gate_db).enter(user.id, _sign_in_with(user))

    assert refused.value.failure == "missing"


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        (("deleted", "version"), "deleted"),
        (("inactive", "version", "email"), "inactive"),
        (("password", "email"), "credentials_changed"),
    ],
)
async def test_the_gate_compares_in_a_fixed_order(
    account_db: AsyncSession,
    gate_db: AsyncSession,
    changes: tuple[str, ...],
    expected: GateFailure,
) -> None:
    user = await add_user(account_db)
    requirement = _sign_in_with(user, email=True)
    for change in changes:
        await _change(account_db, user.id, **CHANGES[change])

    with pytest.raises(AccountGateRefused) as refused:
        await AccountWriteGate(gate_db).enter(user.id, requirement)

    assert refused.value.failure == expected


@pytest.mark.parametrize(
    ("state", "change"),
    [("not_deleted", "inactive"), ("exists", "deleted"), ("may_sign_in", None)],
)
async def test_the_gate_hands_back_the_account_when_the_declared_state_holds(
    account_db: AsyncSession, gate_db: AsyncSession, state: AccountState, change: str | None
) -> None:
    user = await add_user(account_db)
    requirement = AccountRequirement(
        state=state, credentials=Credentials.of(user), email=user.email
    )
    if change is not None:
        await _change(account_db, user.id, **CHANGES[change])

    account = await AccountWriteGate(gate_db).enter(user.id, requirement)

    assert account.id == user.id
    ensure_held(account, gate_db)


async def test_the_gate_locks_the_admins_first_when_asked(
    account_db: AsyncSession, gate_db: AsyncSession
) -> None:
    await add_user(account_db, email="admin@example.com", role="super_admin")
    target = await add_user(account_db, email="target@example.com", is_active=False)
    requirement = AccountRequirement(state="not_deleted")

    account = await AccountWriteGate(gate_db).enter(target.id, requirement, with_active_admins=True)

    assert account.id == target.id
    assert account.user.is_active is False


async def test_the_sync_gate_hands_back_a_deleted_account_for_exists(
    account_db: AsyncSession, sync_db: Session
) -> None:
    user = await add_user(account_db, anonymized=True, is_active=False)

    account = SyncAccountWriteGate(sync_db).enter(user.id, AccountRequirement(state="exists"))

    assert account.id == user.id
    assert account.user.anonymized_at is not None
    ensure_held(account, sync_db)


async def test_the_sync_gate_reports_a_missing_account(
    account_db: AsyncSession, sync_db: Session
) -> None:
    with pytest.raises(AccountGateRefused) as refused:
        SyncAccountWriteGate(sync_db).enter(uuid.uuid4(), AccountRequirement(state="exists"))

    assert refused.value.failure == "missing"
