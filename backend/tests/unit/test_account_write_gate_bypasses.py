"""Bypasses of the account write gate found in cross-model review (issue #1017).

Split from ``test_account_write_gate.py`` by topic (B11). Each sample is a way to get a
``LockedAccount`` without the gate's re-check, or to write before ``ensure_held`` ran;
the check must report every one (agent-rules R8).
"""

from pathlib import Path

import pytest

from tests.support.account_write_gate_check import APP_DIR, SUFFIX, Layer, check, check_seams
from tests.support.account_write_gate_seal import LOCKED_PATH
from tests.support.account_write_gate_seams import SEAM_EXEMPTIONS, WRITE_REPOSITORIES

SERVICE = """\
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.repository import UserRepository
from app.modules.account.service.account_gate import AccountRowLock, AccountWriteGate


class Sample:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._users = UserRepository(db)
        self._gate = AccountWriteGate(db)
"""

REPOSITORY = """\
import uuid

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository.locked_account import LockedAccount, ensure_held


class SampleRepository:
    def __init__(self, session: AsyncSession, other: AsyncSession) -> None:
        self._session = session
        self._other = other
"""

CASES: list[tuple[str, Layer, str, set[str]]] = [
    (
        "row-lock-through-the-gate-module",
        "service",
        SERVICE
        + """
    async def rename(self, user_id: uuid.UUID) -> None:
        account = await AccountRowLock(self._db).acquire(user_id)
        await self._users.set_profile(account, "x", "")
""",
        {"G3", "G5"},
    ),
    (
        "gate-private-lock",
        "service",
        SERVICE.replace("AccountRowLock, ", "")
        + """
    async def rename(self, user_id: uuid.UUID) -> None:
        account = await self._gate._lock.acquire(user_id)
        await self._users.set_profile(account, "x", "")
""",
        {"G3"},
    ),
    (
        "write-before-check",
        "repository",
        REPOSITORY
        + """
    async def rename(self, account: LockedAccount, name: str) -> None:
        await self._session.execute(update(User).where(User.id == account.id).values(name=name))
        ensure_held(account, self._session)
""",
        {"G1"},
    ),
    (
        "check-on-another-session",
        "repository",
        REPOSITORY
        + """
    async def rename(self, account: LockedAccount, name: str) -> None:
        ensure_held(account, self._other)
        await self._session.execute(update(User).where(User.id == account.id).values(name=name))
""",
        {"G1"},
    ),
]


@pytest.mark.parametrize(
    ("layer", "source", "rules"),
    [case[1:] for case in CASES],
    ids=[case[0] for case in CASES],
)
def test_every_review_bypass_is_reported(
    tmp_path: Path, layer: Layer, source: str, rules: set[str]
) -> None:
    path = tmp_path / layer / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(source)

    violations = check([path])

    assert rules <= {v.rule for v in violations}, [str(v) for v in violations]
    assert all(v.message.endswith(SUFFIX) for v in violations)


def test_a_check_first_on_the_own_session_passes(tmp_path: Path) -> None:
    path = tmp_path / "repository" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(
        REPOSITORY
        + '''
    async def rename(self, account: LockedAccount, name: str) -> None:
        """Rename the locked account."""
        ensure_held(account, self._session)
        await self._session.execute(update(User).where(User.id == account.id).values(name=name))
'''
    )

    assert [str(v) for v in check([path])] == []


SEAL_CASES: list[tuple[str, str]] = [
    (
        "read-the-gate-seal",
        "from app.modules.account.service import account_gate\n\nSEAL = account_gate._SEAL\n",
    ),
    (
        "read-a-seal-attribute",
        "def seal_of(account: object) -> object:\n    return account._seal\n",
    ),
    (
        "claim-the-seal-outside-the-gate",
        "from app.modules.account.repository.locked_account import claim_minting_seal\n\n"
        "SEAL = claim_minting_seal()\n",
    ),
    (
        "new-without-init",
        "from app.modules.account.repository import LockedAccount\n\n"
        "FORGED = object.__new__(LockedAccount)\n",
    ),
    (
        "setattr-past-the-guard",
        "def swap(account: object, user: object) -> None:\n"
        '    object.__setattr__(account, "user", user)\n',
    ),
]


@pytest.mark.parametrize("source", [case[1] for case in SEAL_CASES], ids=[c[0] for c in SEAL_CASES])
def test_every_way_to_reach_the_seal_is_reported(tmp_path: Path, source: str) -> None:
    path = tmp_path / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(source)

    violations = check([path])

    assert "G5" in {v.rule for v in violations}, [str(v) for v in violations]
    assert all("AccountWriteGate.enter" in v.message for v in violations)


def test_the_gate_file_itself_is_still_checked(tmp_path: Path) -> None:
    gate = tmp_path / "app" / "modules" / "account" / "service" / "account_gate.py"
    gate.parent.mkdir(parents=True)
    gate.write_text("def seal_of(account: object) -> object:\n    return account._seal\n")

    violations = check([gate], gate_path=gate)

    assert "G5" in {v.rule for v in violations}, [str(v) for v in violations]


def test_a_file_named_like_the_gate_elsewhere_is_not_exempt(tmp_path: Path) -> None:
    path = tmp_path / "app" / "modules" / "account" / "service" / "x" / "account_gate.py"
    path.parent.mkdir(parents=True)
    path.write_text(
        "from app.modules.account.repository.account_lock import AccountRowLock\n"
        "from app.modules.account.repository.locked_account import claim_minting_seal\n\n"
        "SEAL = claim_minting_seal()\n"
    )

    violations = check([path], layer="service")

    assert len([v for v in violations if v.rule == "G5"]) >= 2, [str(v) for v in violations]


def test_building_a_locked_account_in_the_row_lock_file_is_reported(tmp_path: Path) -> None:
    path = tmp_path / "repository" / "account_lock.py"
    path.parent.mkdir(parents=True)
    path.write_text(
        "from app.modules.account.repository.locked_account import LockedAccount\n\n\n"
        "def mint(seal: object, user: object) -> object:\n"
        "    return LockedAccount(seal, user=user, session=None, transaction=None)\n"
    )

    violations = check([path], lock_path=path)

    assert "G4" in {v.rule for v in violations}, [str(v) for v in violations]


def test_a_pause_hook_passed_to_the_gate_is_reported_only_as_a_seam(tmp_path: Path) -> None:
    path = tmp_path / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(
        SERVICE.replace("AccountRowLock, ", "")
        + """
    def paused(self, hook: object) -> AccountWriteGate:
        return AccountWriteGate(self._db, pause=hook)
"""
    )

    assert {v.rule for v in check([path])} == {"G6"}


def test_setattr_inside_locked_account_s_own_class_body_is_not_reported() -> None:
    locked = LOCKED_PATH
    assert "object.__setattr__" in locked.read_text()

    assert [str(v) for v in check([locked], layer="repository")] == []


SEAM_SAMPLES: list[tuple[str, str]] = [
    (
        "aliased-gate-into-a-service",
        "from app.modules.account.service import ProfileService\n"
        "from app.modules.account.service.account_gate import AccountWriteGate\n\n"
        "G = AccountWriteGate\n\n\n"
        "def build(db: object) -> object:\n"
        "    return ProfileService(db, gate=G(db))\n",
    ),
    *[
        (
            f"keyword-{name}",
            f"def build(cls: type, x: object) -> object:\n    return cls({name}=x)\n",
        )
        for name in sorted({"gate", "lock", "pause", "hasher"} | WRITE_REPOSITORIES)
    ],
    (
        "unpacked-into-a-service",
        "from app.modules.account.service import ProfileService\n\n\n"
        "def build(db: object, kw: dict[str, object]) -> object:\n"
        "    return ProfileService(db, **kw)\n",
    ),
    (
        "unpacked-into-an-aliased-service",
        "from app.modules.account.service import ProfileService\n\n"
        "S = ProfileService\n\n\n"
        "def build(db: object, kw: dict[str, object]) -> object:\n"
        "    return S(db, **kw)\n",
    ),
    (
        "class-method-replaced",
        "from app.modules.account.service.account_gate import AccountWriteGate\n\n\n"
        "def f() -> None: ...\n\n\nAccountWriteGate.enter = f\n",
    ),
    (
        "class-setattr",
        "from app.modules.account.repository.account_lock import AccountRowLock\n\n"
        'setattr(AccountRowLock, "acquire", print)\n',
    ),
    (
        "service-gate-replaced",
        "def swap(service: object, x: object) -> None:\n    service._gate = x\n",
    ),
    ("gate-lock-replaced", "def swap(gate: object, x: object) -> None:\n    gate._lock = x\n"),
    (
        "gate-setattr",
        'def swap(service: object, x: object) -> None:\n    setattr(service, "_gate", x)\n',
    ),
    (
        "self-gate-outside-init",
        "class S:\n    def reset(self, x: object) -> None:\n        self._gate = x\n",
    ),
]


@pytest.mark.parametrize("source", [c[1] for c in SEAM_SAMPLES], ids=[c[0] for c in SEAM_SAMPLES])
def test_every_way_to_fill_a_seam_is_reported(tmp_path: Path, source: str) -> None:
    path = tmp_path / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(source)

    assert "G6" in {v.rule for v in check([path])}, [str(v) for v in check([path])]


@pytest.mark.parametrize(
    "source",
    [
        "from app.modules.account.service.reauth_limit import ReauthLimitService\n\n\n"
        "def build(store: object, key: object, h: object) -> object:\n"
        "    return ReauthLimitService(store, key, hasher=h)\n",
        "from app.modules.account.service.account_gate import AccountWriteGate\n\n\n"
        "class S:\n"
        "    def __init__(self, db: object, *, pause: object = None) -> None:\n"
        "        self._gate = AccountWriteGate(db, pause=pause)\n",
    ],
    ids=["reauth-limit-hasher", "service-builds-its-gate"],
)
def test_the_allowed_forms_are_not_seams(tmp_path: Path, source: str) -> None:
    path = tmp_path / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(source)

    assert [str(v) for v in check([path])] == []


def test_every_seam_exemption_has_a_reason() -> None:
    assert all(reason.strip() for reason in SEAM_EXEMPTIONS.values())


def test_the_real_app_fills_no_seam() -> None:
    files = sorted(APP_DIR.rglob("*.py"))

    assert files
    assert [str(v) for v in check_seams(files)] == []
