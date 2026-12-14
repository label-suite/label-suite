"""G6's revocation item: only ``SessionService`` binds ``revoke_all``/``revoke_others``.

Split from ``test_account_write_gate_seam_checks.py`` by topic (B11). Each reported sample
binds a revocation method in ``app/`` outside the module-top-level ``SessionService`` and
revocation protocols of ``app/modules/account/service/session.py``; the exempt classes, test
doubles, names local to a lambda or comprehension and a class with only ``start`` report
nothing.
"""

import ast
from pathlib import Path

import pytest

from tests.support.account_write_gate_check import APP_DIR, SUFFIX, check_seams
from tests.support.account_write_gate_seams import g6_findings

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
