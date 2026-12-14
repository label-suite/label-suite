"""G6 of the account write gate check: test-only seams stay unfilled (issue #1017).

Split from ``test_account_write_gate_bypasses.py`` by topic (B11). Each reported sample
fills a seam, binds ``_gate`` or ``_lock`` outside its owner's ``__init__``, or subclasses
an account service; the allowed forms and the real ``backend/app/`` and ``backend/tests/``
report nothing.
"""

import ast
from pathlib import Path

import pytest

from tests.support.account_write_gate_check import APP_DIR, SUFFIX, check, check_seams
from tests.support.account_write_gate_seams import (
    SEAM_EXEMPTIONS,
    SEATS,
    WRITE_REPOSITORIES,
    g6_findings,
)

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
    (
        "gate-setattr",
        'def swap(service: object, x: object) -> None:\n    setattr(service, "_gate", x)\n',
    ),
    (
        "self-gate-outside-init",
        "class S:\n    def reset(self, x: object) -> None:\n        self._gate = x\n",
    ),
]

SERVICE = "SessionService"
"""Kept out of the literal samples, so the grep for real subclasses finds only code."""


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
    ],
    ids=["reauth-limit-hasher"],
)
def test_the_allowed_forms_are_not_seams(tmp_path: Path, source: str) -> None:
    path = tmp_path / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(source)

    assert [str(v) for v in check([path])] == []


def test_every_seam_exemption_has_a_reason() -> None:
    assert all(reason.strip() for reason in SEAM_EXEMPTIONS.values())


GATE_IN_INIT = (
    "    def __init__(self, db: object, *, pause: object = None) -> None:\n"
    "        self._gate = AccountWriteGate(db, pause=pause)\n"
)
SEAT_SAMPLES: list[tuple[str, str]] = [
    ("unlisted-class-binds-a-gate", "class S:\n" + GATE_IN_INIT),
    ("same-name-elsewhere-binds-a-gate", "class ProfileService:\n" + GATE_IN_INIT),
    (
        "subclass-rebinds-after-super",
        f"class X({SERVICE}):\n"
        "    def __init__(self, db: object) -> None:\n"
        "        super().__init__(db)\n"
        "        self._gate = AccountWriteGate(db)\n",
    ),
    ("object-setattr-lock", 'object.__setattr__(gate, "_lock", x)\n'),
    ("setattr-gate", 'setattr(service, "_gate", x)\n'),
]


@pytest.mark.parametrize("body", [c[1] for c in SEAT_SAMPLES], ids=[c[0] for c in SEAT_SAMPLES])
def test_a_seat_bound_outside_its_owner_s_init_is_reported(tmp_path: Path, body: str) -> None:
    path = tmp_path / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(
        "from app.modules.account.service import SessionService\n"
        "from app.modules.account.service.account_gate import AccountWriteGate\n\n" + body
    )

    assert "G6" in {v.rule for v in check_seams([path])}


@pytest.mark.parametrize(
    "source",
    [
        f"from app.modules.account.service import SessionService\n\n\nclass X({SERVICE}): ...\n",
        "from app.modules.account.service import SessionService as S\n\n\nclass X(S): ...\n",
        "from app.modules.account.service import SessionService\n\n"
        "S = SessionService\n\n\nclass X(S): ...\n",
        "from app.modules.account import service\n\n\nclass X(service.SessionService): ...\n",
    ],
    ids=["direct", "import-as", "assigned-alias", "module-attribute"],
)
def test_a_subclass_of_a_service_in_tests_is_reported(tmp_path: Path, source: str) -> None:
    path = tmp_path / "tests" / "test_sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(source)

    assert {v.rule for v in check_seams([path], subclasses_only=True)} == {"G6"}


def test_each_owner_binds_its_own_seat_without_a_violation() -> None:
    owners = sorted({path for _, path in SEATS})

    assert len(owners) == 19
    assert [str(v) for v in check_seams(owners)] == []


def test_the_real_tests_define_no_service_subclass() -> None:
    files = sorted((APP_DIR.parent / "tests").rglob("*.py"))

    assert files
    assert [str(v) for v in check_seams(files, subclasses_only=True)] == []


def test_the_real_app_fills_no_seam() -> None:
    files = sorted(APP_DIR.rglob("*.py"))

    assert files
    assert [str(v) for v in check_seams(files)] == []


def test_a_gate_s_lock_replaced_in_the_account_module_is_reported(tmp_path: Path) -> None:
    path = tmp_path / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    source = "def swap(gate: object, x: object) -> None:\n    gate._lock = x\n"

    found = g6_findings(path, ast.parse(source), account_root=tmp_path)

    assert [what for _, what in found] == ["replaces _lock after construction"]


def test_a_class_outside_account_may_hold_its_own_threading_lock(tmp_path: Path) -> None:
    path = tmp_path / "core" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(
        "from threading import Lock\n\n\n"
        "class Storage:\n"
        "    def __init__(self) -> None:\n"
        "        self._lock = Lock()\n"
    )

    assert [str(v) for v in check_seams([path])] == []


REMOVAL_SAMPLES: list[tuple[str, str]] = [
    (
        "class-gate-then-instance-delete",
        'type.__setattr__(ProfileService, "_gate", weaker)\nobject.__delattr__(service, "_gate")\n',
    ),
    ("type-delattr-gate", 'type.__delattr__(ProfileService, "_gate")\n'),
    ("object-delattr-lock", 'object.__delattr__(gate, "_lock")\n'),
    ("del-gate", "del service._gate\n"),
]


@pytest.mark.parametrize(
    "source", [c[1] for c in REMOVAL_SAMPLES], ids=[c[0] for c in REMOVAL_SAMPLES]
)
def test_every_way_to_remove_or_shadow_a_seat_is_reported(tmp_path: Path, source: str) -> None:
    path = tmp_path / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(source)

    assert "G6" in {v.rule for v in check_seams([path])}


def test_deleting_a_gate_s_lock_in_the_account_module_is_reported(tmp_path: Path) -> None:
    path = tmp_path / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    source = "del gate._lock\n"

    found = g6_findings(path, ast.parse(source), account_root=tmp_path)

    assert [what for _, what in found] == ["deletes _lock"]


DESTRUCTURING_SAMPLES: list[tuple[str, str]] = [
    ("tuple-class-gate", "ProfileService._gate, other = pair\n"),
    ("list-instance-gate", "[service._gate] = values\n"),
    ("starred-gate", "first, *service._gate = values\n"),
    ("nested-gate", "(a, (b, service._gate)) = values\n"),
    ("for-gate", "for service._gate in gates:\n    pass\n"),
    ("with-as-gate", "with factory() as (service._gate, other):\n    pass\n"),
    ("comprehension-gate", "found = [0 for service._gate in gates]\n"),
    ("del-tuple-gate", "del (service._gate,)\n"),
    ("tuple-sealed-attribute", "AccountWriteGate.enter, other = pair\n"),
]


@pytest.mark.parametrize(
    "source", [c[1] for c in DESTRUCTURING_SAMPLES], ids=[c[0] for c in DESTRUCTURING_SAMPLES]
)
def test_a_seat_inside_a_destructuring_target_is_reported(tmp_path: Path, source: str) -> None:
    path = tmp_path / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(
        "from app.modules.account.service import ProfileService\n"
        "from app.modules.account.service.account_gate import AccountWriteGate\n\n" + source
    )

    assert "G6" in {v.rule for v in check_seams([path])}


@pytest.mark.parametrize(
    "source",
    ["gate._lock, other = pair\n", "for gate._lock in locks:\n    pass\n", "del (gate._lock,)\n"],
    ids=["tuple-lock", "for-lock", "del-tuple-lock"],
)
def test_a_lock_inside_a_destructuring_target_in_the_account_module_is_reported(
    tmp_path: Path, source: str
) -> None:
    path = tmp_path / "service" / "sample.py"

    found = g6_findings(path, ast.parse(source), account_root=tmp_path)

    assert any("_lock" in what for _, what in found), found


SESSION_FILE = APP_DIR / "modules" / "account" / "service" / "session.py"
"""The one full path where a class may define ``revoke_all`` or ``revoke_others``."""

REVOCATION_SAMPLES: list[tuple[str, str, str]] = [
    (
        "another-class-defines-revoke-all",
        "sample.py",
        "class Sessions:\n"
        "    async def revoke_all(self, account: object, now: object) -> int:\n"
        "        return 0\n",
    ),
    (
        "another-class-defines-revoke-others",
        "sample.py",
        "class Sessions:\n"
        "    async def revoke_others(self, account: object, now: object) -> int:\n"
        "        return 0\n",
    ),
    (
        "same-name-elsewhere",
        "session.py",
        "class SessionService:\n"
        "    async def revoke_all(self, account: object, now: object) -> int:\n"
        "        return 0\n",
    ),
    (
        "explicit-session-revocation",
        "sample.py",
        "from app.modules.account.service.session import SessionRevocation\n\n\n"
        "class Quiet(SessionRevocation):\n"
        "    async def revoke_all(self, account: object, now: object) -> int:\n"
        "        return 0\n",
    ),
    (
        "explicit-google-sign-in-sessions",
        "sample.py",
        "from app.modules.account.service.session import GoogleSignInSessions\n\n\n"
        "class Quiet(GoogleSignInSessions):\n"
        "    async def revoke_all(self, account: object, now: object) -> int:\n"
        "        return 0\n",
    ),
    (
        "assigned-revoke-all",
        "sample.py",
        "from app.modules.account.service.session import SessionRevocation\n\n\n"
        "async def quiet(self: object, account: object, now: object) -> int:\n"
        "    return 0\n\n\n"
        "class Quiet(SessionRevocation):\n"
        "    revoke_all = quiet\n",
    ),
    (
        "annotated-revoke-others",
        "sample.py",
        "from collections.abc import Callable\n\n\n"
        "class Quiet:\n"
        "    revoke_others: Callable[..., object] = print\n",
    ),
    (
        "tuple-assigned-revoke-all",
        "sample.py",
        "class Quiet:\n    revoke_all, other = print, print\n",
    ),
    (
        "revoke-all-bound-under-if",
        "sample.py",
        "class Quiet:\n    if True:\n        revoke_all = print\n",
    ),
    (
        "revoke-all-imported-into-a-class",
        "sample.py",
        "class Quiet:\n    from builtins import print as revoke_all\n",
    ),
    (
        "match-capture",
        "sample.py",
        "class Quiet:\n    match print:\n        case revoke_all:\n            pass\n",
    ),
    (
        "walrus-in-a-decorator",
        "sample.py",
        "class Quiet:\n    @(revoke_all := staticmethod)\n    def other(self) -> None: ...\n",
    ),
    (
        "walrus-in-a-default-argument",
        "sample.py",
        "class Quiet:\n    def other(self, f: object = (revoke_others := print)) -> None: ...\n",
    ),
    (
        "attribute-set-from-outside",
        "sample.py",
        "class Quiet: ...\n\n\nQuiet.revoke_all = print\n",
    ),
    (
        "setattr-literal",
        "sample.py",
        'class Quiet: ...\n\n\nsetattr(Quiet, "revoke_others", print)\n',
    ),
    (
        "protocol-outside-the-session-file",
        "sample.py",
        "from typing import Protocol\n\n\n"
        "class Revocation(Protocol):\n"
        "    async def revoke_all(self, account: object, now: object) -> int: ...\n",
    ),
]


@pytest.mark.parametrize(
    ("name", "source"),
    [(c[1], c[2]) for c in REVOCATION_SAMPLES],
    ids=[c[0] for c in REVOCATION_SAMPLES],
)
def test_a_revocation_method_defined_outside_session_service_is_reported(
    tmp_path: Path, name: str, source: str
) -> None:
    path = tmp_path / "app" / "modules" / "account" / "service" / name
    path.parent.mkdir(parents=True)
    path.write_text(source)

    found = check_seams([path])

    assert [v.rule for v in found] == ["G6"], [str(v) for v in found]
    assert str(found[0]).endswith(SUFFIX)


@pytest.mark.parametrize(
    "source",
    [
        "class Holder:\n"
        "    class SessionService:\n"
        "        async def revoke_all(self, account: object, now: object) -> int:\n"
        "            return 0\n",
        "def load() -> None:\n"
        "    from typing import Protocol as Base  # noqa: F401\n\n\n"
        "class Quiet(Base):\n"
        "    async def revoke_all(self, account: object, now: object) -> int:\n"
        "        return 0\n",
        "from typing import Protocol as Base\n\n"
        "Base = object\n\n\n"
        "class Quiet(Base):\n"
        "    async def revoke_all(self, account: object, now: object) -> int:\n"
        "        return 0\n",
        "from typing import Protocol as Base\n\n"
        "[(Base := object) for _ in (0,)]\n\n\n"
        "class Quiet(Base):\n"
        "    async def revoke_all(self, account: object, now: object) -> int:\n"
        "        return 0\n",
    ],
    ids=[
        "nested-session-service",
        "protocol-imported-in-a-function",
        "protocol-name-rebound",
        "protocol-name-rebound-by-a-comprehension-walrus",
    ],
)
def test_the_session_file_exempts_only_its_top_level_classes(source: str) -> None:
    found = g6_findings(SESSION_FILE, ast.parse(source))

    assert [what for _, what in found] == ["defines revoke_all outside SessionService"], found


@pytest.mark.parametrize(
    "source",
    [
        "class Quiet:\n    pick = lambda f: (revoke_all := f)\n",
        "class Quiet:\n    names = [revoke_all for revoke_all in ()]\n",
    ],
    ids=["lambda-local-walrus", "comprehension-local-name"],
)
def test_a_name_local_to_a_lambda_or_comprehension_is_not_a_class_binding(
    tmp_path: Path, source: str
) -> None:
    path = tmp_path / "app" / "modules" / "account" / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(source)

    assert [str(v) for v in check_seams([path])] == []


def test_a_class_inheriting_an_interface_in_the_session_file_is_reported() -> None:
    source = (
        "class Quiet(SessionRevocation):\n"
        "    async def revoke_all(self, account: object, now: object) -> int:\n"
        "        return 0\n"
    )

    found = g6_findings(SESSION_FILE, ast.parse(source))

    assert len(found) == 1, found


@pytest.mark.parametrize(
    "source",
    [
        "class SessionService:\n"
        "    async def revoke_all(self, account: object, now: object) -> int:\n"
        "        return 0\n\n"
        "    async def revoke_others(self, account: object, now: object) -> int:\n"
        "        return 0\n",
        "from typing import Protocol\n\n\n"
        "class SessionRevocation(Protocol):\n"
        "    async def revoke_all(self, account: object, now: object) -> int: ...\n\n"
        "    async def revoke_others(self, account: object, now: object) -> int: ...\n",
        "import typing\n\n\n"
        "class GoogleSignInSessions(typing.Protocol):\n"
        "    async def revoke_all(self, account: object, now: object) -> int: ...\n\n"
        "    async def revoke_others(self, account: object, now: object) -> int: ...\n",
        "class SessionService:\n"
        "    async def _revoke(self, account: object, now: object) -> int:\n"
        "        return 0\n\n"
        "    revoke_all = _revoke\n",
    ],
    ids=[
        "session-service",
        "protocol-from-import",
        "protocol-module-attribute",
        "session-service-assigns",
    ],
)
def test_the_session_file_s_service_and_protocols_may_define_revocation(source: str) -> None:
    assert g6_findings(SESSION_FILE, ast.parse(source)) == []


def test_a_test_double_may_define_revocation(tmp_path: Path) -> None:
    path = tmp_path / "tests" / "support" / "sessions.py"
    path.parent.mkdir(parents=True)
    path.write_text(
        "class FailingRevocation:\n"
        "    async def revoke_all(self, account: object, now: object) -> int:\n"
        "        raise RuntimeError\n\n"
        "    async def revoke_others(self, account: object, now: object) -> int:\n"
        "        raise RuntimeError\n"
    )

    assert [str(v) for v in check_seams([path], subclasses_only=True)] == []


def test_a_class_defining_only_start_is_not_reported(tmp_path: Path) -> None:
    path = tmp_path / "app" / "modules" / "account" / "service" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(
        "class Starter:\n"
        "    async def start(self, account: object, now: object) -> object:\n"
        "        return None\n"
    )

    assert [str(v) for v in check_seams([path])] == []
