"""The G4 and G5 parts of the account write gate check: the seal and the row locks.

Split from ``account_write_gate_check.py`` and ``account_write_gate_parse.py`` to keep
each within the 400-line limit (backend-agent-rules B11). The gate and the row lock file
are compared by full path, never by file name, and the exemptions cover only naming the
row locks and the seal (issue #1017, ruling 12).
"""

import ast
from pathlib import Path

from tests.support.account_write_gate_parse import ACCOUNT_DIR, LOCK_CLASSES, Module

__all__ = ["GATE_PATH", "LOCKED_PATH", "LOCK_PATH", "g4_findings", "g5_findings"]

GATE_PATH = ACCOUNT_DIR / "service" / "account_gate.py"
"""The gate, compared by full path: the only file that may claim or name the seal."""
LOCK_PATH = ACCOUNT_DIR / "repository" / "account_lock.py"
"""The row locks, compared by full path: with the gate, the only file naming them."""
LOCKED_PATH = ACCOUNT_DIR / "repository" / "locked_account.py"
"""Where ``LockedAccount`` is defined; its own ``__init__`` sets its slots."""
GATES = {"AccountWriteGate", "SyncAccountWriteGate"}
_SEAL_NAMES = {"_SEAL", "claim_minting_seal"}


def names_lock(node: ast.AST) -> bool:
    """Return whether ``node`` names ``AccountRowLock`` or ``SyncAccountRowLock``."""
    if isinstance(node, ast.Name):
        return node.id in LOCK_CLASSES
    if isinstance(node, ast.Attribute):
        return node.attr in LOCK_CLASSES
    return isinstance(node, ast.alias) and node.name in LOCK_CLASSES


def injects_lock(node: ast.AST) -> bool:
    """Return whether ``node`` passes ``lock=`` to one of the gates."""
    if not isinstance(node, ast.Call):
        return False
    func = node.func
    name = func.id if isinstance(func, ast.Name) else getattr(func, "attr", None)
    return name in GATES and any(k.arg == "lock" for k in node.keywords)


def names_seal(node: ast.AST) -> bool:
    """Return whether ``node`` names the gate's ``_SEAL`` or ``claim_minting_seal``."""
    if isinstance(node, ast.Name):
        return node.id in _SEAL_NAMES
    if isinstance(node, ast.Attribute):
        return node.attr in _SEAL_NAMES
    return isinstance(node, ast.alias) and node.name in _SEAL_NAMES


def reads_seal(node: ast.AST) -> bool:
    """Return whether ``node`` reads a ``._seal`` attribute."""
    return (
        isinstance(node, ast.Attribute) and node.attr == "_seal" and isinstance(node.ctx, ast.Load)
    )


def _object_call(node: ast.AST, name: str) -> ast.Call | None:
    if (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr == name
        and isinstance(node.func.value, ast.Name)
        and node.func.value.id == "object"
    ):
        return node
    return None


def news_locked(node: ast.AST, locked_names: set[str]) -> bool:
    """Return whether ``node`` is ``object.__new__(LockedAccount)``, aliases included."""
    call = _object_call(node, "__new__")
    return call is not None and any(
        (isinstance(arg, ast.Name) and arg.id in locked_names)
        or (isinstance(arg, ast.Attribute) and arg.attr == "LockedAccount")
        for arg in call.args
    )


def sets_past_guard(node: ast.AST) -> bool:
    """Return whether ``node`` is ``object.__setattr__(...)``, which skips the guard."""
    return _object_call(node, "__setattr__") is not None


def g4_findings(module: Module, gate_path: Path) -> list[tuple[ast.AST, str]]:
    """Return each ``LockedAccount(...)`` built outside the gate (full path)."""
    if module.path.resolve() == gate_path.resolve():
        return []
    return [
        (node, "builds a LockedAccount outside the gate")
        for node in ast.walk(module.tree)
        if isinstance(node, ast.Call)
        and (
            (isinstance(node.func, ast.Name) and node.func.id in module.locked_names)
            or (isinstance(node.func, ast.Attribute) and node.func.attr == "LockedAccount")
        )
    ]


def _locked_account_body(module: Module) -> set[int]:
    """Return the ids of the nodes inside ``class LockedAccount`` in its own module."""
    if module.path.resolve() != LOCKED_PATH.resolve():
        return set()
    return {
        id(node)
        for cls in module.tree.body
        if isinstance(cls, ast.ClassDef) and cls.name == "LockedAccount"
        for node in ast.walk(cls)
    }


def g5_findings(module: Module, gate_path: Path, lock_path: Path) -> list[tuple[ast.AST, str]]:
    """Guard the row locks, the seal and ``LockedAccount``'s constructor.

    Only the gate and the row lock file (full paths) may name the row locks, and only
    the gate may name ``_SEAL`` or ``claim_minting_seal``. Nothing anywhere, those two
    files included, passes the gate a ``lock``, reads ``._seal``, calls
    ``object.__new__(LockedAccount)`` or ``object.__setattr__`` (outside
    ``LockedAccount``'s own class body).
    """
    here = module.path.resolve()
    lock_home = here in {gate_path.resolve(), lock_path.resolve()}
    seal_home = here == gate_path.resolve()
    own_body = _locked_account_body(module)
    found: list[tuple[ast.AST, str]] = []

    def flag(node: ast.AST, what: str) -> None:
        found.append((node, what))

    for node in ast.walk(module.tree):
        if names_lock(node) and not lock_home:
            flag(node, "names the account row lock")
        elif names_seal(node) and not seal_home:
            flag(node, "names the gate's minting seal")
        elif injects_lock(node):
            flag(node, "passes the gate its own lock")
        elif reads_seal(node):
            flag(node, "reads a LockedAccount's seal")
        elif news_locked(node, module.locked_names):
            flag(node, "makes a LockedAccount without its constructor")
        elif sets_past_guard(node) and id(node) not in own_body:
            flag(node, "sets an attribute past LockedAccount's guard")
    return found
