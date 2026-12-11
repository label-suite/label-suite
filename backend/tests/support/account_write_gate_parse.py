"""``ast`` reading for the account write gate check (issue #1017).

Split from ``account_write_gate_check.py`` to keep both within the 400-line limit
(backend-agent-rules B11): this file parses a module, finds what its names are bound to
and which classes write accounts; the rules themselves live in the check.
"""

import ast
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

__all__ = [
    "ACCOUNT_DIR",
    "SKIPPED_FILES",
    "Layer",
    "Module",
    "Registry",
    "accepted_names",
    "annotation_class",
    "assigned_attributes",
    "calls_sql_write",
    "first_param",
    "is_session_write",
    "layer_of",
    "mentions_locked",
    "params_of",
    "parse",
    "receiver_class",
    "root_name",
    "scanned_files",
]

ACCOUNT_DIR = Path(__file__).resolve().parents[2] / "app" / "modules" / "account"

Layer = Literal["repository", "service"]

_SQL_WRITES = {
    ("sqlalchemy", "update"),
    ("sqlalchemy", "delete"),
    ("sqlalchemy", "insert"),
}
_STATEMENT_BUILDERS = {"dialect_insert", "candidate_insert"}
_SESSION_WRITES = {"add", "add_all", "delete", "merge"}
SKIPPED_FILES = {"purge_statements.py"}


def scanned_files(root: Path = ACCOUNT_DIR) -> list[Path]:
    """Return the account module's repository, service and router files and ``tasks.py``."""
    files = [root / "tasks.py"]
    for package in ("repository", "service", "router"):
        files += sorted((root / package).glob("*.py"))
    return [path for path in files if path.exists()]


def layer_of(path: Path) -> Layer:
    return "repository" if path.parent.name == "repository" else "service"


def annotation_class(node: ast.expr | None) -> str | None:
    """Return the class an annotation names, ignoring ``| None``."""
    if node is None:
        return None
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value.split("|")[0].strip() or None
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
        return annotation_class(node.left) or annotation_class(node.right)
    return None


def mentions_locked(node: ast.expr | None) -> bool:
    return node is not None and any(
        (isinstance(n, ast.Name) and n.id == "LockedAccount")
        or (isinstance(n, ast.Constant) and n.value == "LockedAccount")
        for n in ast.walk(node)
    )


def params_of(func: ast.FunctionDef | ast.AsyncFunctionDef) -> list[ast.arg]:
    args = func.args
    return [*args.posonlyargs, *args.args, *args.kwonlyargs]


def first_param(func: ast.FunctionDef | ast.AsyncFunctionDef) -> ast.arg | None:
    positional = [*func.args.posonlyargs, *func.args.args]
    rest = positional[1:] if positional and positional[0].arg in ("self", "cls") else positional
    return rest[0] if rest else None


@dataclass
class Module:
    path: Path
    tree: ast.Module
    layer: Layer
    sql_writes: set[str]
    builders: set[str]


def parse(path: Path, layer: Layer) -> Module:
    tree = ast.parse(path.read_text(), filename=str(path))
    sql_writes: set[str] = set()
    builders: set[str] = set()
    for node in ast.walk(tree):
        if not isinstance(node, ast.ImportFrom) or node.module is None:
            continue
        for alias in node.names:
            bound = alias.asname or alias.name
            module = node.module
            if (module, alias.name) in _SQL_WRITES or (
                module.startswith("sqlalchemy.dialects.") and alias.name == "insert"
            ):
                sql_writes.add(bound)
            if module.endswith("repository.avatar_reclaims") and alias.name in _STATEMENT_BUILDERS:
                builders.add(bound)
    if path.name == "avatar_reclaims.py":
        builders |= _STATEMENT_BUILDERS
    return Module(path, tree, layer, sql_writes, builders)


class Registry:
    """What every class of the account module writes and holds, by name."""

    def __init__(self, modules: Iterable[Module]) -> None:
        self.write_methods: dict[str, set[str]] = {}
        self.attributes: dict[str, dict[str, str]] = {}
        self.locked_returning: set[str] = set()
        for module in modules:
            for cls in (n for n in module.tree.body if isinstance(n, ast.ClassDef)):
                self._read_class(cls)
            for func in module.tree.body:
                if isinstance(func, ast.FunctionDef | ast.AsyncFunctionDef) and mentions_locked(
                    func.returns
                ):
                    self.locked_returning.add(func.name)

    def _read_class(self, cls: ast.ClassDef) -> None:
        writes = self.write_methods.setdefault(cls.name, set())
        attributes = self.attributes.setdefault(cls.name, {})
        for func in cls.body:
            if not isinstance(func, ast.FunctionDef | ast.AsyncFunctionDef):
                continue
            first = first_param(func)
            if first is not None and mentions_locked(first.annotation):
                writes.add(func.name)
            if mentions_locked(func.returns):
                self.locked_returning.add(func.name)
            if func.name == "__init__":
                attributes.update(init_attributes(func))

    @property
    def all_write_names(self) -> set[str]:
        return {name for names in self.write_methods.values() for name in names}


def init_attributes(func: ast.FunctionDef | ast.AsyncFunctionDef) -> dict[str, str]:
    """Map ``self._x`` to the class ``__init__`` assigns it, where that can be told."""
    params = {arg.arg: annotation_class(arg.annotation) for arg in params_of(func)}
    found: dict[str, str] = {}
    for node in ast.walk(func):
        if not isinstance(node, ast.Assign) or len(node.targets) != 1:
            continue
        target = node.targets[0]
        if not (
            isinstance(target, ast.Attribute)
            and isinstance(target.value, ast.Name)
            and target.value.id == "self"
        ):
            continue
        values = node.value.values if isinstance(node.value, ast.BoolOp) else [node.value]
        for value in values:
            name: str | None = None
            if isinstance(value, ast.Name):
                name = params.get(value.id)
            elif isinstance(value, ast.Call) and isinstance(value.func, ast.Name):
                name = value.func.id
            if name:
                found[target.attr] = name
                break
    return found


def calls_sql_write(node: ast.Call, module: Module) -> bool:
    return isinstance(node.func, ast.Name) and node.func.id in (module.sql_writes | module.builders)


def is_session_write(node: ast.Call) -> bool:
    func = node.func
    return (
        isinstance(func, ast.Attribute)
        and func.attr in _SESSION_WRITES
        and isinstance(func.value, ast.Attribute)
        and func.value.attr == "_session"
        and isinstance(func.value.value, ast.Name)
        and func.value.value.id == "self"
    )


def assigned_attributes(node: ast.AST) -> Iterator[ast.Attribute]:
    if isinstance(node, ast.Assign):
        targets: list[ast.expr] = list(node.targets)
    elif isinstance(node, ast.AugAssign | ast.AnnAssign):
        targets = [node.target]
    else:
        return
    while targets:
        target = targets.pop()
        if isinstance(target, ast.Tuple | ast.List):
            targets.extend(target.elts)
        elif isinstance(target, ast.Attribute):
            yield target


def root_name(node: ast.expr) -> str | None:
    while isinstance(node, ast.Attribute | ast.Subscript):
        node = node.value
    return node.id if isinstance(node, ast.Name) else None


def accepted_names(func: ast.FunctionDef | ast.AsyncFunctionDef, registry: Registry) -> set[str]:
    accepted = {a.arg for a in params_of(func) if mentions_locked(a.annotation)}
    for node in ast.walk(func):
        if not isinstance(node, ast.Assign | ast.AnnAssign) or node.value is None:
            continue
        from_gate = any(
            isinstance(call, ast.Call)
            and (
                (
                    isinstance(call.func, ast.Attribute)
                    and call.func.attr in registry.locked_returning
                )
                or (isinstance(call.func, ast.Name) and call.func.id in registry.locked_returning)
            )
            for call in ast.walk(node.value)
        )
        if not from_gate:
            continue
        targets = node.targets if isinstance(node, ast.Assign) else [node.target]
        for target in targets:
            for name in ast.walk(target):
                if isinstance(name, ast.Name):
                    accepted.add(name.id)
    return accepted


def receiver_class(
    receiver: ast.expr,
    own_class: str | None,
    params: dict[str, str | None],
    registry: Registry,
) -> tuple[bool, str | None]:
    """Return (resolvable, class); ``resolvable`` is False for an unresolved ``self._x``."""
    if isinstance(receiver, ast.Name):
        if receiver.id == "self":
            return True, own_class
        return True, params.get(receiver.id)
    if isinstance(receiver, ast.Call) and isinstance(receiver.func, ast.Name):
        return True, receiver.func.id
    if (
        isinstance(receiver, ast.Attribute)
        and isinstance(receiver.value, ast.Name)
        and receiver.value.id == "self"
    ):
        held = registry.attributes.get(own_class or "", {}).get(receiver.attr)
        return held is not None, held
    return True, None
