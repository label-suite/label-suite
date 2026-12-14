"""Only ``app.core.passwords`` may reference the hashing-parameter override (test-argon2-params D6).

Production never calls ``set_hashing_parameters``; the test process does through its own
harness. Scanning the ``app`` package keeps another module from adopting the override.
"""

import ast
from pathlib import Path

import pytest

APP_ROOT = Path(__file__).resolve().parents[2] / "app"
OWNER = APP_ROOT / "core" / "passwords.py"
OVERRIDE_NAMES = {"set_hashing_parameters", "HashingParameters"}


def _references(source: str) -> set[str]:
    """Return what ``source`` uses of the override: names, strings and star-imports."""
    found: set[str] = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.ImportFrom):
            found |= {alias.name for alias in node.names} & OVERRIDE_NAMES
            if node.module == "app.core.passwords" and any(a.name == "*" for a in node.names):
                found.add("*")
        elif isinstance(node, ast.Constant) and node.value in OVERRIDE_NAMES:
            found.add(str(node.value))
        elif isinstance(node, ast.Name) and node.id in OVERRIDE_NAMES:
            found.add(node.id)
        elif isinstance(node, ast.Attribute) and node.attr in OVERRIDE_NAMES:
            found.add(node.attr)
    return found


def test_no_app_module_other_than_passwords_references_the_override() -> None:
    files = [path for path in APP_ROOT.rglob("*.py") if path != OWNER]

    assert files, "the scan found no app files"
    offenders = {
        str(path.relative_to(APP_ROOT)): _references(path.read_text(encoding="utf-8"))
        for path in files
    }
    assert {name: refs for name, refs in offenders.items() if refs} == {}


@pytest.mark.parametrize(
    "source",
    [
        "from app.core.passwords import set_hashing_parameters\n",
        "from app.core.passwords import HashingParameters as H\n",
        "from app.core.passwords import *\n",
        "import app.core.passwords as p\np.set_hashing_parameters(None)\n",
        'getattr(passwords, "set_hashing_parameters")\n',
        'passwords.__dict__["HashingParameters"]\n',
    ],
)
def test_the_scan_detects_every_form_of_reference(source: str) -> None:
    assert _references(source)
