"""G6's revocation item: only ``SessionService`` provides ``revoke_all``/``revoke_others``.

Split from ``account_write_gate_seams.py`` to keep it within the 400-line limit
(backend-agent-rules B11). The services that only revoke sessions take the
``SessionRevocation`` protocol (Google sign-in takes ``GoogleSignInSessions``), so the type
checker accepts any object with matching methods. This item keeps ``backend/app/`` from
providing one: it reports ``revoke_all`` or ``revoke_others`` bound in a class body's own scope
(``scope_bindings``: ``def``, ``class``, plain, annotated, augmented or destructured
assignment, loop, ``with … as`` and ``except … as`` targets, imports, ``match`` captures, the
walrus operator, and the decorators, defaults and annotations of a nested ``def``, all also
inside the body's control blocks; a function, lambda or nested class body is its own scope
and is not read, and a comprehension's iteration targets are local to it while a ``:=``
inside it binds the enclosing scope), an attribute of that name assigned or deleted anywhere
(``Quiet.revoke_all = f``), and ``setattr``/``delattr``,
``object.__setattr__``/``type.__setattr__`` naming it as a literal.

The only exemption is the full path ``app/modules/account/service/session.py``
(``REVOCATION_OWNER``), and there only a module-top-level class: the one named
``SessionService``, or one whose own bases list ``typing.Protocol`` directly. ``Protocol``
and ``typing`` are resolved from module-scope bindings only, and a name counts only when
every module-scope binding of it is that import (``from typing import Protocol [as X]``,
``import typing [as t]``); an import inside a function, or a name also bound another way,
does not count. A nested class of either name, a class that inherits one of the protocols,
and a protocol in another file are not exempt.

Left to review: a revocation reached by a dynamic name (``getattr``/``setattr`` with a
variable, ``exec``/``eval``, ``__dict__``); ``setattr``/``delattr`` reached under another
name (``from builtins import setattr as bind``), which is reflection inside the trust
boundary of the account write gate's ruling 13, like the other reflection
``account_write_gate_check.py`` leaves to review; an object built at run time
(``SimpleNamespace`` and the like) passed as ``sessions``; and a protocol method with a
default body, which a class that inherits the protocol gets without binding ``revoke_all``
itself (the protocols only write ``...``).
"""

import ast
from pathlib import Path

__all__ = ["REVOCATION_OWNER", "bound_targets", "leaves", "revocation_findings"]

REVOCATION_OWNER = (
    Path(__file__).resolve().parents[2] / "app" / "modules" / "account" / "service" / "session.py"
)
"""The one full path whose ``SessionService`` and protocols may bind a revocation method."""

_METHODS = frozenset({"revoke_all", "revoke_others"})


def leaves(target: ast.expr) -> list[ast.expr]:
    """Return the targets inside ``target``, through tuples, lists and starred names."""
    if isinstance(target, ast.Tuple | ast.List):
        return [leaf for item in target.elts for leaf in leaves(item)]
    if isinstance(target, ast.Starred):
        return leaves(target.value)
    return [target]


def bound_targets(node: ast.AST) -> list[ast.expr]:
    """Return every target ``node`` binds, destructured: assignments, loops, ``as``."""
    if isinstance(node, ast.Assign):
        roots = list(node.targets)
    elif isinstance(node, ast.AnnAssign | ast.AugAssign | ast.For | ast.AsyncFor):
        roots = [node.target]
    elif isinstance(node, ast.comprehension):
        roots = [node.target]
    elif isinstance(node, ast.With | ast.AsyncWith):
        roots = [item.optional_vars for item in node.items if item.optional_vars is not None]
    else:
        return []
    return [leaf for root in roots for leaf in leaves(root)]


_NEW_SCOPES = (ast.Lambda, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
"""Scopes a ``:=`` inside them binds in; a comprehension is not one (PEP 572)."""


def _walrus_targets(expr: ast.AST) -> list[tuple[ast.AST, str]]:
    """Return the ``:=`` names ``expr`` binds in the scope evaluating it.

    A lambda, function or class has its own scope, so its inside is not read. A
    comprehension is read: its iteration targets are local to it and are never collected,
    but a ``:=`` inside it binds in the enclosing scope (PEP 572).
    """
    found: list[tuple[ast.AST, str]] = []
    stack = [] if isinstance(expr, _NEW_SCOPES) else [expr]
    while stack:
        node = stack.pop()
        if isinstance(node, ast.NamedExpr) and isinstance(node.target, ast.Name):
            found.append((node, node.target.id))
        stack += [c for c in ast.iter_child_nodes(node) if not isinstance(c, _NEW_SCOPES)]
    return found


def _pattern_names(pattern: ast.pattern) -> list[str]:
    """Return the names a ``match`` pattern captures (``as``, ``*rest``, ``**rest``)."""
    names: list[str] = []
    for node in ast.walk(pattern):
        if isinstance(node, ast.MatchAs | ast.MatchStar) and node.name:
            names.append(node.name)
        if isinstance(node, ast.MatchMapping) and node.rest:
            names.append(node.rest)
    return names


def _def_header(stmt: ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef) -> list[ast.AST]:
    """Return the parts of a ``def`` or ``class`` evaluated in the enclosing scope."""
    parts: list[ast.AST] = list(stmt.decorator_list)
    if isinstance(stmt, ast.ClassDef):
        return parts + stmt.bases + [k.value for k in stmt.keywords]
    args = stmt.args
    parts += [d for d in (*args.defaults, *args.kw_defaults) if d is not None]
    every = (*args.posonlyargs, *args.args, *args.kwonlyargs, args.vararg, args.kwarg)
    parts += [a.annotation for a in every if a is not None and a.annotation is not None]
    return parts + ([stmt.returns] if stmt.returns is not None else [])


def scope_bindings(body: list[ast.stmt]) -> list[tuple[ast.AST, str]]:
    """Return every name a module or class body binds in its own scope, with the node.

    Control blocks (``if``, ``for``, ``while``, ``with``, ``try``, ``match``) bind in the same
    scope, so they are entered; the decorators, defaults and annotations of a nested ``def``
    and the decorators, bases and keywords of a nested ``class`` run in this scope too. A
    function, lambda or nested class body has its own scope and is not read; in a
    comprehension only a ``:=`` counts, since its iteration targets are local to it.
    """
    found: list[tuple[ast.AST, str]] = []
    for stmt in body:
        if isinstance(stmt, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
            found.append((stmt, stmt.name))
            for part in _def_header(stmt):
                found += _walrus_targets(part)
            continue
        if isinstance(stmt, ast.Import | ast.ImportFrom):
            found += [(stmt, (a.asname or a.name).split(".")[0]) for a in stmt.names]
        found += [(stmt, t.id) for t in bound_targets(stmt) if isinstance(t, ast.Name)]
        if isinstance(stmt, ast.TypeAlias) and isinstance(stmt.name, ast.Name):
            found.append((stmt, stmt.name.id))
        for _field, value in ast.iter_fields(stmt):
            for item in value if isinstance(value, list) else [value]:
                found += _part_bindings(item)
    return found


def _part_bindings(item: object) -> list[tuple[ast.AST, str]]:
    """Return what one field of a statement binds in the statement's own scope."""
    if isinstance(item, ast.stmt):
        return scope_bindings([item])
    if isinstance(item, ast.ExceptHandler):
        named: list[tuple[ast.AST, str]] = [(item, item.name)] if item.name else []
        caught = _walrus_targets(item.type) if item.type else []
        return named + caught + scope_bindings(item.body)
    if isinstance(item, ast.match_case):
        captured: list[tuple[ast.AST, str]] = [
            (item.pattern, name) for name in _pattern_names(item.pattern)
        ]
        guarded = _walrus_targets(item.guard) if item.guard else []
        return captured + guarded + scope_bindings(item.body)
    if isinstance(item, ast.withitem):
        return _walrus_targets(item.context_expr)
    if isinstance(item, ast.expr):
        return _walrus_targets(item)
    return []


def _module_imports(tree: ast.Module) -> tuple[set[str], set[str]]:
    """Return the module-scope names bound only to ``typing.Protocol``, and only to ``typing``.

    Every module-scope binding of a name must be that import; a name also bound any other
    way (or imported only inside a function) does not count, which fails closed.
    """
    bindings: dict[str, list[tuple[ast.AST, str]]] = {}
    for node, name in scope_bindings(tree.body):
        bindings.setdefault(name, []).append((node, name))

    def imports(node: ast.AST, name: str, module: str | None, member: str) -> bool:
        if module is not None and not (isinstance(node, ast.ImportFrom) and node.module == module):
            return False
        if module is None and not isinstance(node, ast.Import):
            return False
        names = node.names if isinstance(node, ast.Import | ast.ImportFrom) else []
        return any(a.name == member and (a.asname or a.name) == name for a in names)

    protocols = {
        n for n, b in bindings.items() if all(imports(x, n, "typing", "Protocol") for x, _ in b)
    }
    modules = {n for n, b in bindings.items() if all(imports(x, n, None, "typing") for x, _ in b)}
    return protocols, modules


def _lists_protocol(cls: ast.ClassDef, protocols: set[str], modules: set[str]) -> bool:
    """Whether the class's own bases name ``typing.Protocol`` directly."""
    for base in cls.bases:
        if isinstance(base, ast.Name) and base.id in protocols:
            return True
        if (
            isinstance(base, ast.Attribute)
            and base.attr == "Protocol"
            and isinstance(base.value, ast.Name)
            and base.value.id in modules
        ):
            return True
    return False


def _attribute_findings(tree: ast.Module) -> list[tuple[ast.AST, str]]:
    """Report a revocation method set or removed as an attribute, by any spelling."""
    found: list[tuple[ast.AST, str]] = []
    for node in ast.walk(tree):
        targets = bound_targets(node)
        if isinstance(node, ast.Delete):
            targets = [leaf for root in node.targets for leaf in leaves(root)]
        found += [
            (node, f"sets {t.attr} on another object")
            for t in targets
            if isinstance(t, ast.Attribute) and t.attr in _METHODS
        ]
        if not isinstance(node, ast.Call) or len(node.args) < 2:
            continue
        func = node.func
        callee = func.id if isinstance(func, ast.Name) else getattr(func, "attr", "")
        name = node.args[1]
        if (
            callee in {"setattr", "delattr", "__setattr__", "__delattr__"}
            and isinstance(name, ast.Constant)
            and name.value in _METHODS
        ):
            found.append((node, f"sets {name.value} with {callee}"))
    return found


def revocation_findings(path: Path, tree: ast.Module) -> list[tuple[ast.AST, str]]:
    """Return every revocation method bound in ``tree`` outside the exemption.

    Args:
        path: The file's path; only ``REVOCATION_OWNER`` has an exemption.
        tree: The parsed file.
    """
    owner = path.resolve() == REVOCATION_OWNER
    protocols, modules = _module_imports(tree)
    top_level = {id(node) for node in tree.body if isinstance(node, ast.ClassDef)}
    found = _attribute_findings(tree)
    for cls in ast.walk(tree):
        if not isinstance(cls, ast.ClassDef):
            continue
        if (
            owner
            and id(cls) in top_level
            and (cls.name == "SessionService" or _lists_protocol(cls, protocols, modules))
        ):
            continue
        found += [
            (node, f"defines {name} outside SessionService")
            for node, name in scope_bindings(cls.body)
            if name in _METHODS
        ]
    return found
