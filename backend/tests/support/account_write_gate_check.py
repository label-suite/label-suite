"""Architecture check: every write to an account goes through the account write gate.

Parses the account module with ``ast`` (agent-rules R8) and reports six rules (issue
#1017, system-design §架構測試的規則):

- G1: a repository method that writes must take a ``LockedAccount`` parameter, and its
  first statement after the docstring must be ``ensure_held(<that parameter>,
  self._session)``; a check after a write, or on another session, does not count. A write
  is: a name bound to SQLAlchemy's ``update``, ``delete`` or ``insert`` (from
  ``sqlalchemy`` or any ``sqlalchemy.*`` module, aliases included); ``sa.update(...)`` on
  a name bound to a SQLAlchemy module (``import sqlalchemy as sa``, or ``from sqlalchemy
  import sql as sa``, resolved with ``importlib.util.find_spec``);
  ``Model.__table__.update()`` (and ``delete``, ``insert``); a module-level helper in a
  repository file that does any of these, through any chain of helpers;
  ``self._session.add``/``add_all``/``delete``/``merge``; or an attribute set on one of
  the method's parameters. A private method passes when every caller in its class passes
  or is exempt. ``EXEMPTIONS`` lists the rest, with reasons.
- G2: a service, router or ``tasks.py`` may not set an account column on an object (``=``,
  ``+=``, tuple targets, ``self.user.name = ...``, ``setattr(obj, "column", ...)``), make
  a SQLAlchemy write as G1 binds it, or call
  ``self._session.add``/``add_all``/``delete``/``merge``. Column names come from the seven
  account tables' metadata at run time; ``self.<column> = ...`` on the object itself is
  not one.
- G3: a call to a write method (one whose first parameter is a ``LockedAccount``) must
  pass, as that argument, a ``LockedAccount`` parameter or a name assigned from a call
  that returns a ``LockedAccount`` (``AccountWriteGate.enter``, or a service helper
  annotated to return one); what the row locks' ``acquire`` hands out is never trusted,
  even through the gate's own ``_lock``. Receivers resolve through ``self._x``, ``name =
  self._x`` in the same function, annotated parameters and direct ``Cls(...)``; an
  unresolved ``self._x`` calling a write method's name is a violation too. The trusted
  sources are matched by method name (``enter`` and the annotated helpers), so a
  same-named method on another object is not told apart; at run time ``ensure_held`` and
  the seal refuse what such a method returns.
- G4: ``LockedAccount(...)`` is built only in
  ``app/modules/account/service/account_gate.py`` (compared by full path); an alias
  (``LockedAccount as Held``) and ``module.LockedAccount(...)`` count. A build without the
  seal fails at run time anyway; this only reports it earlier.
- G5: only the gate (full path) may name ``_SEAL`` or ``claim_minting_seal`` (a bare name,
  an attribute or an import). No file, the gate included, may read ``._seal``, call
  ``object.__new__(LockedAccount)``, or call ``object.__setattr__`` outside
  ``LockedAccount``'s own class body. Auxiliary item: only the gate and
  ``app/modules/account/repository/account_lock.py`` (full paths) may name
  ``AccountRowLock`` or ``SyncAccountRowLock``.
- G6 (``account_write_gate_seams.py``; ``check_seams`` reads ``backend/app/``, and its
  subclass item also ``backend/tests/``): no test-only seam filled, no ``**`` into an
  account service, ``._gate``/``._lock`` bound only in the owner's own ``__init__``, no
  attribute of the gates or row locks changed, no ``revoke_all``/``revoke_others`` defined
  outside ``SessionService`` and its protocols, and no subclass of an account service.

At run time ``ensure_held`` refuses a ``LockedAccount`` the gate did not mint (ruling
12); G1, G2 and G5 matter, and G3 and G4 report earlier what would fail at run time.

What the check lets through, by design or because ``ast`` cannot see it:
- raw SQL, for example ``text("UPDATE users ...")`` passed to ``execute``, which never
  goes through a repository write and so never meets ``ensure_held``;
- the seal fetched under a dynamic name, through ``exec``, ``eval`` or ``getattr``;
- attributes changed via ``exec``/``eval``/``__dict__``; methods got by ``getattr``, then called;
- calls on a local variable whose class is unknown: anything other than the receivers G3
  resolves, such as a repository built in one statement and assigned to a name;
- for G6, a seam reached by a dynamic name (``getattr``/``setattr`` with a variable name,
  ``exec``/``eval``), ``vars(service)``/``__dict__``, or a class aliased by other means
  than plain assignment or ``import … as``;
- an object built at run time (``SimpleNamespace`` and the like) passed as ``sessions``, and
  ``setattr``/``delattr`` reached under another name to set ``revoke_all``/``revoke_others``
  (reflection inside ruling 13's trust boundary, below);
- a revocation protocol method with a default body: a class that inherits the protocol gets
  ``revoke_all`` without defining it, so G6 does not see it (the protocols only write ``...``);
- other reflection on the gates, row locks and services (ruling 13): replacing or deleting
  a class method or attribute other than ``_gate``/``_lock`` through ``type.__setattr__``
  or ``type.__delattr__``, literal name or not, dynamic names, metaclass tricks, ``gc``,
  ``ctypes``, ``vars()``/``__dict__`` and ``exec``/``eval``; review owns these, CI claims
  no coverage (G6 reports those two calls only with a literal ``"_gate"``/``"_lock"``);
- account data written outside the account module (``Modules do not import each other``
  stops that import), and ``backend/alembic/`` and ``backend/app/scripts/``, not scanned.
"""

import ast
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

from tests.support.account_write_gate_parse import (
    SKIPPED_FILES,
    Layer,
    Module,
    Registry,
    accepted_names,
    account_columns,
    annotation_class,
    assigned_attributes,
    calls_sql_write,
    checks_first,
    is_session_write,
    layer_of,
    mentions_locked,
    module_writers,
    params_of,
    parse,
    receiver_class,
    root_name,
    scanned_files,
)
from tests.support.account_write_gate_seal import (
    GATE_PATH,
    LOCK_PATH,
    g4_findings,
    g5_findings,
)
from tests.support.account_write_gate_seams import g6_findings

__all__ = [
    "APP_DIR",
    "EXEMPTIONS",
    "SUFFIX",
    "Layer",
    "Violation",
    "account_columns",
    "check",
    "check_seams",
    "scanned_files",
]

APP_DIR = Path(__file__).resolve().parents[2] / "app"
"""``backend/app/``, the whole tree G6 reads."""

SUFFIX = (
    "enter the account write gate first: AccountWriteGate.enter "
    "(app/modules/account/service/account_gate.py)"
)

EXEMPTIONS: dict[str, str] = {
    "UserRepository.add": "creates a new account, which has no row to lock yet",
    "AccountSessionRepository.log_out": "ends this device's own session without the account",
    "AccountSessionRepository.end_without_logout": (
        "ends the replaced account's session on this device during a registration"
    ),
    "RegistrationRequestRepository": "keyed by Email, owned by no account",
    "PasswordResetRequestRepository": "keyed by Email, owned by no account",
    "RetentionRepository": "retention and purging run at deployment level, outside requests",
    "AvatarOrphanSweepRepository.start_cycle": "the sweep's cycle, owned by no account",
    "AvatarOrphanSweepRepository.advance_cursor": "the sweep's cursor, owned by no account",
    "AvatarOrphanSweepRepository.complete_cycle": "the sweep's cycle, owned by no account",
    "AccountRowLock": "the gate's own row lock",
    "SyncAccountRowLock": "the gate's own row lock",
}
"""G1 exemptions, ``Class`` or ``Class.method``, each with its reason (design D6)."""


@dataclass(frozen=True)
class Violation:
    """One broken rule: code, file, line and a message ending with ``SUFFIX``."""

    rule: str
    path: Path
    line: int
    message: str

    def __str__(self) -> str:
        return f"{self.path}:{self.line}: {self.rule} {self.message}"


def _violation(rule: str, path: Path, node: ast.AST, what: str) -> Violation:
    return Violation(rule, path, getattr(node, "lineno", 0), f"{what}; {SUFFIX}")


Function = ast.FunctionDef | ast.AsyncFunctionDef


@dataclass(frozen=True)
class _Method:
    """What one repository method does: writes directly, calls ``self`` methods, is held."""

    writes: bool
    calls: frozenset[str]
    held: bool


def _read_method(func: Function, module: Module) -> _Method:
    params = {arg.arg for arg in params_of(func)} - {"self", "cls"}
    locked = {a.arg for a in params_of(func) if mentions_locked(a.annotation)}
    writes = False
    calls: set[str] = set()
    for node in ast.walk(func):
        writes |= any(root_name(a) in params for a in assigned_attributes(node))
        if not isinstance(node, ast.Call):
            continue
        writes |= calls_sql_write(node, module) or is_session_write(node)
        callee = node.func
        if isinstance(callee, ast.Attribute) and root_name(callee) == "self":
            calls.add(callee.attr)
    return _Method(writes, frozenset(calls), checks_first(func, locked))


def _writers(methods: dict[str, _Method]) -> set[str]:
    """Return the methods that write directly or through a writing method of the class."""
    writers = {name for name, method in methods.items() if method.writes}
    grown = True
    while grown:
        more = {name for name, m in methods.items() if m.calls & writers} - writers
        writers |= more
        grown = bool(more)
    return writers


def _check_g1(module: Module, cls: ast.ClassDef) -> list[Violation]:
    if cls.name in EXEMPTIONS:
        return []
    funcs = {f.name: f for f in cls.body if isinstance(f, ast.FunctionDef | ast.AsyncFunctionDef)}
    methods = {name: _read_method(func, module) for name, func in funcs.items()}

    def passes(name: str) -> bool:
        return methods[name].held or f"{cls.name}.{name}" in EXEMPTIONS

    violations: list[Violation] = []
    for name in sorted(_writers(methods)):
        if passes(name):
            continue
        callers = {other for other, m in methods.items() if name in m.calls}
        if name.startswith("_") and callers and all(passes(c) for c in callers):
            continue
        violations.append(
            _violation(
                "G1",
                module.path,
                funcs[name],
                f"{cls.name}.{name} writes account data without a LockedAccount parameter "
                "passed to ensure_held",
            )
        )
    return violations


def _check_g2(module: Module, columns: frozenset[str]) -> list[Violation]:
    violations: list[Violation] = []
    for node in ast.walk(module.tree):
        for attribute in assigned_attributes(node):
            own = isinstance(attribute.value, ast.Name) and attribute.value.id == "self"
            if attribute.attr in columns and not own:
                violations.append(
                    _violation(
                        "G2", module.path, attribute, f"sets account column '{attribute.attr}'"
                    )
                )
        if not isinstance(node, ast.Call):
            continue
        if calls_sql_write(node, module):
            violations.append(_violation("G2", module.path, node, "writes with SQLAlchemy"))
        if is_session_write(node):
            violations.append(_violation("G2", module.path, node, "writes through the session"))
        if (
            isinstance(node.func, ast.Name)
            and node.func.id == "setattr"
            and len(node.args) >= 2
            and isinstance(node.args[1], ast.Constant)
            and node.args[1].value in columns
        ):
            violations.append(
                _violation("G2", module.path, node, f"sets account column '{node.args[1].value}'")
            )
    return violations


def _scopes(module: Module) -> list[tuple[str | None, Function]]:
    scopes: list[tuple[str | None, Function]] = []
    for top in module.tree.body:
        if isinstance(top, ast.ClassDef):
            scopes += [
                (top.name, f)
                for f in top.body
                if isinstance(f, ast.FunctionDef | ast.AsyncFunctionDef)
            ]
        elif isinstance(top, ast.FunctionDef | ast.AsyncFunctionDef):
            scopes.append((None, top))
    return scopes


def _g3_call(
    node: ast.Call, own_class: str | None, func: Function, registry: Registry, accepted: set[str]
) -> str | None:
    """Return why ``node`` breaks G3, or ``None`` when it does not."""
    if not isinstance(node.func, ast.Attribute) or node.func.attr not in registry.all_write_names:
        return None
    method = node.func.attr
    params = {a.arg: annotation_class(a.annotation) for a in params_of(func)}
    receiver = _local_alias(node.func.value, func)
    resolvable, cls = receiver_class(receiver, own_class, params, registry)
    if resolvable and (cls is None or method not in registry.write_methods.get(cls, set())):
        return None
    first = node.args[0] if node.args else None
    if isinstance(first, ast.Name) and first.id in accepted:
        return None
    if not resolvable:
        return f"'{method}' is called on a receiver whose class is unknown"
    return f"'{method}' gets an account the gate did not hand out"


def _local_alias(receiver: ast.expr, func: Function) -> ast.expr:
    """Follow ``name = self._x`` in ``func``, so ``name.write(...)`` resolves as ``self._x``."""
    if not isinstance(receiver, ast.Name):
        return receiver
    for node in ast.walk(func):
        if (
            isinstance(node, ast.Assign)
            and len(node.targets) == 1
            and isinstance(node.targets[0], ast.Name)
            and node.targets[0].id == receiver.id
            and isinstance(node.value, ast.Attribute)
            and root_name(node.value) == "self"
        ):
            return node.value
    return receiver


def _check_g3(module: Module, registry: Registry) -> list[Violation]:
    violations: list[Violation] = []
    for own_class, func in _scopes(module):
        accepted = accepted_names(func, registry)
        for node in ast.walk(func):
            if isinstance(node, ast.Call):
                why = _g3_call(node, own_class, func, registry, accepted)
                if why is not None:
                    violations.append(_violation("G3", module.path, node, why))
    return violations


def _check_g4(module: Module, gate_path: Path) -> list[Violation]:
    return [_violation("G4", module.path, n, w) for n, w in g4_findings(module, gate_path)]


def _check_g5(module: Module, gate_path: Path, lock_path: Path) -> list[Violation]:
    findings = g5_findings(module, gate_path, lock_path)
    return [_violation("G5", module.path, n, w) for n, w in findings]


def _check_g6(path: Path, tree: ast.Module, *, only: bool = False) -> list[Violation]:
    found = g6_findings(path, tree, subclasses_only=only)
    return [_violation("G6", path, n, w) for n, w in found]


def check_seams(paths: Iterable[Path], *, subclasses_only: bool = False) -> list[Violation]:
    """Return G6 violations in ``paths``: all of G6 for ``app/``, subclasses for ``tests/``."""
    violations: list[Violation] = []
    for path in paths:
        violations += _check_g6(path, ast.parse(path.read_text()), only=subclasses_only)
    return sorted(violations, key=lambda v: (str(v.path), v.line))


def check(
    paths: Iterable[Path],
    *,
    layer: Layer | None = None,
    gate_path: Path = GATE_PATH,
    lock_path: Path = LOCK_PATH,
) -> list[Violation]:
    """Return every G1–G6 violation in ``paths``, in file and line order.

    Args:
        paths: Files to check. Their layer comes from the parent directory
            (``repository`` or not) unless ``layer`` is given.
        layer: Treat every path as this layer, for files outside the module tree.
        gate_path: The gate's full path; tests point it at a sample to show the
            gate file is still checked.
        lock_path: The row lock file's full path, likewise.

    Returns:
        The violations; empty when every write goes through the gate.
    """
    checked = [parse(path, layer or layer_of(path)) for path in paths]
    checked = [m for m in checked if m.path.name not in SKIPPED_FILES]
    known = {m.path.resolve() for m in checked}
    reference = [
        parse(path, layer_of(path))
        for path in scanned_files()
        if path.resolve() not in known and path.name not in SKIPPED_FILES
    ]
    modules = [*reference, *checked]
    writers = module_writers(m for m in modules if m.layer == "repository")
    for module in modules:
        module.builders = writers
    registry = Registry(modules)
    columns = account_columns()
    violations: list[Violation] = []
    for module in checked:
        if module.layer == "repository":
            for cls in (n for n in module.tree.body if isinstance(n, ast.ClassDef)):
                violations += _check_g1(module, cls)
        else:
            violations += _check_g2(module, columns)
        violations += _check_g3(module, registry)
        violations += _check_g4(module, gate_path)
        violations += _check_g5(module, gate_path, lock_path)
        violations += _check_g6(module.path, module.tree)
    return sorted(violations, key=lambda v: (str(v.path), v.line, v.rule))
