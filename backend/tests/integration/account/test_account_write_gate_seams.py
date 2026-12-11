"""The account services build their own gate, and nothing can stand in for it (both tiers).

Issue #1017, ruling 12 follow-up: the 18 account services take no ``gate`` and always
build the real gate on their own session; the two gates and the two row locks cannot be
subclassed or have a method replaced on an instance; and a row lock only accepts a
session whose type is exactly ``AsyncSession`` or ``Session``, so a proxy around a real
session cannot fake the lock. Split from ``test_account_write_gate_runtime.py`` by topic
to keep both within the 400-line limit (B11).
"""

import inspect
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import Session

from app.core.db import create_sync_engine
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AccountRowLock, SyncAccountRowLock
from app.modules.account.service import (
    AvatarOrphanSweepService,
    AvatarReclaimService,
    EmailChangeService,
    EmailChangeVerificationService,
    GoogleAccountChangeService,
    GoogleLinkService,
    GoogleLoginService,
    NotificationPreferenceService,
    PasswordChangeService,
    PasswordLinkService,
    PasswordLoginService,
    PasswordResetService,
    ProfileService,
    RegistrationService,
    SessionService,
    UserAdminService,
    UserDeletionService,
    UserInvitationService,
)
from app.modules.account.service.account_gate import (
    AccountRequirement,
    AccountWriteGate,
    SyncAccountWriteGate,
    sealed_service,
)
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user

pytestmark = pytest.mark.integration

SYNC_SERVICES: tuple[type, ...] = (AvatarReclaimService, AvatarOrphanSweepService)
SERVICES: tuple[type, ...] = (
    ProfileService,
    NotificationPreferenceService,
    EmailChangeService,
    EmailChangeVerificationService,
    GoogleLoginService,
    GoogleLinkService,
    GoogleAccountChangeService,
    PasswordLoginService,
    PasswordChangeService,
    PasswordResetService,
    PasswordLinkService,
    RegistrationService,
    SessionService,
    UserAdminService,
    UserDeletionService,
    UserInvitationService,
    *SYNC_SERVICES,
)
SEALED: tuple[type, ...] = (
    AccountWriteGate,
    SyncAccountWriteGate,
    AccountRowLock,
    SyncAccountRowLock,
)
UNTRUSTED = "account_lock_untrusted_session"


@pytest.fixture
async def gate_db(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> AsyncIterator[AsyncSession]:
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session
        await session.rollback()


@pytest.fixture
def sync_db(account_db: AsyncSession, tmp_path: Path) -> Iterator[Session]:
    engine = create_sync_engine(make_test_database_settings(tmp_path))
    try:
        with Session(engine) as session:
            yield session
            session.rollback()
    finally:
        engine.dispose()


@pytest.fixture
def statements(migrated_engine: AsyncEngine) -> Iterator[list[str]]:
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_args: Any) -> None:
        seen.append(statement)

    event.listen(migrated_engine.sync_engine, "before_cursor_execute", record)
    yield seen
    event.remove(migrated_engine.sync_engine, "before_cursor_execute", record)


def _required(cls: type) -> dict[str, object]:
    """Stand-ins for every required argument after ``db``; none is touched on build."""
    parameters = list(inspect.signature(cls.__init__).parameters.values())[2:]
    return {p.name: object() for p in parameters if p.default is p.empty}


def _session_for(cls: type, gate_db: AsyncSession, sync_db: Session) -> AsyncSession | Session:
    return sync_db if cls in SYNC_SERVICES else gate_db


@pytest.mark.parametrize("cls", SERVICES, ids=[c.__name__ for c in SERVICES])
async def test_no_account_service_takes_a_gate(
    cls: type, gate_db: AsyncSession, sync_db: Session
) -> None:
    db = _session_for(cls, gate_db, sync_db)

    with pytest.raises(TypeError):
        cls(db, **_required(cls), gate=AccountWriteGate(gate_db))


@pytest.mark.parametrize("cls", SERVICES, ids=[c.__name__ for c in SERVICES])
async def test_every_account_service_builds_the_real_gate_on_its_own_session(
    cls: type, gate_db: AsyncSession, sync_db: Session
) -> None:
    db = _session_for(cls, gate_db, sync_db)

    gate = cls(db, **_required(cls))._gate

    expected = SyncAccountWriteGate if cls in SYNC_SERVICES else AccountWriteGate
    assert type(gate) is expected
    assert gate._session is db


@pytest.mark.parametrize("cls", SEALED, ids=[c.__name__ for c in SEALED])
def test_the_gates_and_row_locks_cannot_be_subclassed(cls: type) -> None:
    with pytest.raises(TypeError):
        type("Wrapped", (cls,), {})


async def test_a_method_cannot_be_replaced_on_a_gate_or_a_row_lock(
    gate_db: AsyncSession, sync_db: Session
) -> None:
    async def enter(*_args: object, **_kwargs: object) -> None:
        return None

    for target, name in (
        (AccountWriteGate(gate_db), "enter"),
        (SyncAccountWriteGate(sync_db), "enter"),
        (AccountRowLock(gate_db), "acquire"),
        (SyncAccountRowLock(sync_db), "acquire"),
    ):
        with pytest.raises(AttributeError):
            setattr(target, name, enter)


class _Proxy:
    """Delegates everything to a real session; only its type differs."""

    def __init__(self, inner: object) -> None:
        self._inner = inner

    def __getattr__(self, name: str) -> object:
        return getattr(self._inner, name)


class _AsyncSubclass(AsyncSession):
    pass


class _SyncSubclass(Session):
    pass


async def test_a_row_lock_refuses_a_session_that_is_not_exactly_a_session(
    gate_db: AsyncSession,
    sync_db: Session,
    migrated_engine: AsyncEngine,
    statements: list[str],
) -> None:
    subclassed = _AsyncSubclass(migrated_engine)
    sync_subclassed = _SyncSubclass(sync_db.get_bind())
    try:
        for build, session in (
            (AccountRowLock, _Proxy(gate_db)),
            (AccountWriteGate, _Proxy(gate_db)),
            (AccountRowLock, subclassed),
            (AccountWriteGate, subclassed),
            (SyncAccountRowLock, _Proxy(sync_db)),
            (SyncAccountWriteGate, _Proxy(sync_db)),
            (SyncAccountRowLock, sync_subclassed),
            (SyncAccountWriteGate, sync_subclassed),
        ):
            with pytest.raises(RuntimeError, match=UNTRUSTED):
                build(session)
    finally:
        await subclassed.close()
        sync_subclassed.close()
    assert statements == []


async def test_a_session_from_the_fixtures_mints_as_usual(
    account_db: AsyncSession, gate_db: AsyncSession, sync_db: Session
) -> None:
    user = await add_user(account_db)
    exists = AccountRequirement(state="exists")

    user_id = user.id
    account = await AccountWriteGate(gate_db).enter(user_id, exists)
    assert type(account) is LockedAccount and account.id == user_id
    await gate_db.rollback()
    synced = SyncAccountWriteGate(sync_db).enter(user_id, exists)

    assert type(synced) is LockedAccount and synced.id == user_id


@pytest.mark.parametrize("cls", SERVICES, ids=[c.__name__ for c in SERVICES])
def test_no_account_service_can_be_subclassed(cls: type) -> None:
    with pytest.raises(TypeError, match="account_service_is_final"):
        type("Wrapped", (cls,), {})


@pytest.mark.parametrize("cls", SERVICES, ids=[c.__name__ for c in SERVICES])
async def test_a_service_s_gate_cannot_be_rebound(
    cls: type, gate_db: AsyncSession, sync_db: Session
) -> None:
    service = cls(_session_for(cls, gate_db, sync_db), **_required(cls))
    gate = service._gate

    with pytest.raises(AttributeError, match="account_gate_already_bound"):
        service._gate = AccountWriteGate(gate_db)

    assert service._gate is gate


async def test_a_gate_s_lock_cannot_be_rebound(gate_db: AsyncSession, sync_db: Session) -> None:
    for gate, lock in (
        (AccountWriteGate(gate_db), AccountRowLock(gate_db)),
        (SyncAccountWriteGate(sync_db), SyncAccountRowLock(sync_db)),
    ):
        with pytest.raises(AttributeError):
            gate._lock = lock  # type: ignore[assignment]


@pytest.mark.parametrize("cls", SERVICES, ids=[c.__name__ for c in SERVICES])
async def test_a_service_s_gate_cannot_be_deleted(
    cls: type, gate_db: AsyncSession, sync_db: Session
) -> None:
    service = cls(_session_for(cls, gate_db, sync_db), **_required(cls))
    gate = service._gate

    with pytest.raises(AttributeError, match="account_gate_not_removable"):
        del service._gate

    assert service._gate is gate


async def test_a_gate_s_lock_cannot_be_deleted(gate_db: AsyncSession, sync_db: Session) -> None:
    for gate in (AccountWriteGate(gate_db), SyncAccountWriteGate(sync_db)):
        lock = gate._lock
        with pytest.raises(AttributeError, match="account_gate_lock_not_removable"):
            del gate._lock
        assert gate._lock is lock


def test_a_service_class_cannot_define_its_own_gate() -> None:
    class Shadowed:
        _gate = None

    with pytest.raises(TypeError, match="account_gate_class_attribute"):
        sealed_service(Shadowed)
