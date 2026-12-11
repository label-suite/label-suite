"""``ast`` reading for the account write gate check (issue #1017).

Split from ``account_write_gate_check.py`` to keep both within the 400-line limit
(backend-agent-rules B11): this file parses a module, finds what its names are bound to
and which classes write accounts; the rules themselves live in the check.
"""

import ast
import importlib.util
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from app.modules.account.models import (
    AccountEmailChangeRequest,
    AccountNotificationPreference,
    AccountPasswordToken,
    AccountRefreshToken,
    AccountSession,
    User,
)
from app.modules.account.models.avatar_reclaims import AccountAvatarReclaimCandidate

__all__ = [
    "ACCOUNT_DIR",
    "LOCK_CLASSES",
    "SKIPPED_FILES",
    "Layer",
    "Module",
    "Registry",
    "accepted_names",
    "account_columns",
    "annotation_class",
    "assigned_attributes",
    "calls_sql_write",
    "checks_first",
    "first_param",
    "is_session_write",
    "layer_of",
    "module_writers",
    "mentions_locked",
    "params_of",
    "parse",
    "receiver_class",
    "root_name",
    "scanned_files",
]

ACCOUNT_DIR = Path(__file__).resolve().parents[2] / "app" / "modules" / "account"

Layer = Literal["repository", "service"]

_SQL_WRITE_NAMES = {"update", "delete", "insert"}
LOCK_CLASSES = frozenset({"AccountRowLock", "SyncAccountRowLock"})
"""The gate's row locks: what they hand out is never trusted by G3."""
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
    """One parsed file and what its names are bound to.

    Attributes:
        sql_writes: Names bound to SQLAlchemy's ``update``, ``delete`` or ``insert``
            (from ``sqlalchemy`` or any ``sqlalchemy.*`` module, aliases included).
        sql_modules: Names bound to ``sqlalchemy`` or one of its modules.
        locked_names: Names bound to ``LockedAccount``, aliases included.
        builders: Module-level functions that build or run a write; ``check`` fills it
            for every scanned module, so a helper imported from another file counts.
    """

    path: Path
    tree: ast.Module
    layer: Layer
    sql_writes: set[str]
    sql_modules: set[str]
    locked_names: set[str]
    builders: set[str]


def _is_sqlalchemy(module: str) -> bool:
    return module == "sqlalchemy" or module.startswith("sqlalchemy.")


def _is_sqlalchemy_submodule(package: str, name: str) -> bool:
    """Return whether ``from <package> import <name>`` binds a SQLAlchemy module.

    Resolved with ``importlib.util.find_spec`` on the installed SQLAlchemy, so
    ``from sqlalchemy import sql`` or ``from sqlalchemy.sql import expression`` count and
    a function such as ``update`` does not.
    """
    if not _is_sqlalchemy(package):
        return False
    try:
        return importlib.util.find_spec(f"{package}.{name}") is not None
    except (ImportError, ValueError):
        return False


def parse(path: Path, layer: Layer) -> Module:
    tree = ast.parse(path.read_text(), filename=str(path))
    sql_writes: set[str] = set()
    sql_modules: set[str] = set()
    locked_names = {"LockedAccount"}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if _is_sqlalchemy(alias.name):
                    sql_modules.add(alias.asname or alias.name.split(".")[0])
        if not isinstance(node, ast.ImportFrom) or node.module is None:
            continue
        for alias in node.names:
            bound = alias.asname or alias.name
            if _is_sqlalchemy(node.module) and alias.name in _SQL_WRITE_NAMES:
                sql_writes.add(bound)
            elif _is_sqlalchemy_submodule(node.module, alias.name):
                sql_modules.add(bound)
            if alias.name == "LockedAccount":
                locked_names.add(bound)
    return Module(path, tree, layer, sql_writes, sql_modules, locked_names, set())


def module_writers(modules: Iterable[Module]) -> set[str]:
    """Return the module-level functions that write, through any chain of helpers."""
    functions = [
        (module, func)
        for module in modules
        for func in module.tree.body
        if isinstance(func, ast.FunctionDef | ast.AsyncFunctionDef)
    ]
    writers: set[str] = set()
    grown = True
    while grown:
        grown = False
        for module, func in functions:
            if func.name in writers:
                continue
            module.builders = writers
            if any(isinstance(n, ast.Call) and calls_sql_write(n, module) for n in ast.walk(func)):
                writers.add(func.name)
                grown = True
    return writers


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
            if mentions_locked(func.returns) and cls.name not in LOCK_CLASSES:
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
    """Return whether ``node`` builds or runs a database write.

    A name bound to SQLAlchemy's ``update``/``delete``/``insert`` or to a writing
    module-level helper; ``sa.update(...)`` on a name bound to a SQLAlchemy module; or
    ``Model.__table__.update()`` (and ``delete``, ``insert``).
    """
    func = node.func
    if isinstance(func, ast.Name):
        return func.id in module.sql_writes or func.id in module.builders
    if not isinstance(func, ast.Attribute) or func.attr not in _SQL_WRITE_NAMES:
        return False
    if isinstance(func.value, ast.Attribute) and func.value.attr == "__table__":
        return True
    return root_name(func) in module.sql_modules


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


def checks_first(func: ast.FunctionDef | ast.AsyncFunctionDef, locked: set[str]) -> bool:
    """Return whether the first statement after the docstring is the held check.

    It must be ``ensure_held(<LockedAccount parameter>, self._session)``: a check after
    a write, or on another session, does not count.
    """
    body = func.body
    if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant):
        body = body[1:]
    if not body or not isinstance(body[0], ast.Expr):
        return False
    call = body[0].value
    return (
        isinstance(call, ast.Call)
        and isinstance(call.func, ast.Name)
        and call.func.id == "ensure_held"
        and len(call.args) == 2
        and isinstance(call.args[0], ast.Name)
        and call.args[0].id in locked
        and isinstance(call.args[1], ast.Attribute)
        and call.args[1].attr == "_session"
        and root_name(call.args[1]) == "self"
    )


def account_columns() -> frozenset[str]:
    """Return every column name of the seven account tables, from their metadata."""
    models = (
        User,
        AccountSession,
        AccountRefreshToken,
        AccountPasswordToken,
        AccountEmailChangeRequest,
        AccountNotificationPreference,
        AccountAvatarReclaimCandidate,
    )
    return frozenset(column.name for model in models for column in model.__table__.columns)
