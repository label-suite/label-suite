"""Only ``app.core.passwords`` may reference the hashing-parameter override (test-argon2-params D6).

Production never calls ``set_hashing_parameters``; the test process does through its own
harness. Scanning the ``app`` package keeps another module from adopting the override.
"""

import ast
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parents[2] / "app"
OWNER = APP_ROOT / "core" / "passwords.py"
OVERRIDE_NAMES = {"set_hashing_parameters", "HashingParameters"}


def _references(path: Path) -> set[str]:
    found: set[str] = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.ImportFrom):
            found |= {alias.name for alias in node.names} & OVERRIDE_NAMES
        elif isinstance(node, ast.Name) and node.id in OVERRIDE_NAMES:
            found.add(node.id)
        elif isinstance(node, ast.Attribute) and node.attr in OVERRIDE_NAMES:
            found.add(node.attr)
    return found


def test_no_app_module_other_than_passwords_references_the_override() -> None:
    files = [path for path in APP_ROOT.rglob("*.py") if path != OWNER]

    assert files, "the scan found no app files"
    offenders = {str(path.relative_to(APP_ROOT)): _references(path) for path in files}
    assert {name: refs for name, refs in offenders.items() if refs} == {}


def test_the_scan_detects_a_reference(tmp_path: Path) -> None:
    probe = tmp_path / "probe.py"
    probe.write_text("from app.core.passwords import set_hashing_parameters\n")

    assert _references(probe) == {"set_hashing_parameters"}
