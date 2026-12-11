"""Every class that builds a gate is a known, sealed account service (both tiers).

Issue #1017, ruling 12 follow-up: the list of account services that build their own
account write gate is written only here. Every module under
``app/modules/account/service/`` is imported and read with ``ast``; the classes whose
``__init__`` assigns ``self._gate`` must be exactly that list, and each of them refuses a
subclass and a second ``_gate`` at run time. A new service that builds a gate without
``@sealed_service`` fails here.
"""

import ast
import importlib
import inspect
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import Session

from app.core.db import create_sync_engine
from app.modules.account.service.account_gate import AccountWriteGate
from tests.conftest import make_test_database_settings

pytestmark = pytest.mark.integration

SERVICE_DIR = Path(__file__).resolve().parents[3] / "app" / "modules" / "account" / "service"
SYNC = {"AvatarReclaimService", "AvatarOrphanSweepService"}
EXPECTED = {
    "ProfileService",
    "NotificationPreferenceService",
    "EmailChangeService",
    "EmailChangeVerificationService",
    "GoogleLoginService",
    "GoogleLinkService",
    "GoogleAccountChangeService",
    "PasswordLoginService",
    "PasswordChangeService",
    "PasswordResetService",
    "PasswordLinkService",
    "RegistrationService",
    "SessionService",
    "UserAdminService",
    "UserDeletionService",
    "UserInvitationService",
    *SYNC,
}


def _assigns_self_gate(cls: ast.ClassDef) -> bool:
    for func in cls.body:
        if isinstance(func, ast.FunctionDef) and func.name == "__init__":
            for node in ast.walk(func):
                if isinstance(node, ast.Assign | ast.AnnAssign):
                    targets = node.targets if isinstance(node, ast.Assign) else [node.target]
                    if any(
                        isinstance(t, ast.Attribute)
                        and t.attr == "_gate"
                        and isinstance(t.value, ast.Name)
                        and t.value.id == "self"
                        for t in targets
                    ):
                        return True
    return False


def _discovered() -> dict[str, type]:
    found: dict[str, type] = {}
    for path in sorted(SERVICE_DIR.glob("*.py")):
        module = importlib.import_module(f"app.modules.account.service.{path.stem}")
        tree = ast.parse(path.read_text(), filename=str(path))
        for node in tree.body:
            if isinstance(node, ast.ClassDef) and _assigns_self_gate(node):
                found[node.name] = getattr(module, node.name)
    return found


DISCOVERED = _discovered()


@pytest.fixture
async def gate_db(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> AsyncIterator[AsyncSession]:
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session


@pytest.fixture
def sync_db(account_db: AsyncSession, tmp_path: Path) -> Iterator[Session]:
    engine = create_sync_engine(make_test_database_settings(tmp_path))
    try:
        with Session(engine) as session:
            yield session
    finally:
        engine.dispose()


def test_the_classes_that_build_a_gate_are_exactly_the_account_services() -> None:
    assert set(DISCOVERED) == EXPECTED


@pytest.mark.parametrize("name", sorted(EXPECTED))
async def test_every_discovered_service_is_sealed(
    name: str, gate_db: AsyncSession, sync_db: Session
) -> None:
    cls = DISCOVERED[name]
    parameters = list(inspect.signature(cls.__init__).parameters.values())[2:]
    required = {p.name: object() for p in parameters if p.default is p.empty}
    service = cls(sync_db if name in SYNC else gate_db, **required)

    with pytest.raises(TypeError):
        type("Wrapped", (cls,), {})
    with pytest.raises(AttributeError):
        service._gate = AccountWriteGate(gate_db)
