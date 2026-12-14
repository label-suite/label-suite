"""G6's revocation item: only ``SessionService`` provides ``revoke_all``/``revoke_others``.

Split from ``account_write_gate_seams.py`` to keep it within the 400-line limit
(backend-agent-rules B11). The services that only revoke sessions take the
``SessionRevocation`` protocol (Google sign-in takes ``GoogleSignInSessions``), so the type
checker accepts any object with matching methods. This item keeps ``backend/app/`` from
providing one: it reports ``revoke_all`` or ``revoke_others`` bound in a class body (``def``,
plain, annotated, augmented or destructured assignment, loop and ``with … as`` targets,
imports, a nested class, the walrus operator, and the same forms inside ``if``, ``for``,
``while``, ``with``, ``try`` and ``match`` blocks of the body), an attribute of that name
assigned or deleted anywhere (``Quiet.revoke_all = f``), and ``setattr``/``delattr``,
``object.__setattr__``/``type.__setattr__`` naming it as a literal.

The only exemption is the full path ``app/modules/account/service/session.py``
(``REVOCATION_OWNER``), and there only a class body: of the class named ``SessionService``,
or of a class whose own bases list ``typing.Protocol`` directly (``Protocol`` bound by
``from typing import Protocol``, or ``typing.Protocol`` with ``typing`` imported). A class
that inherits one of the protocols is not exempt, nor is a protocol in another file.

Left to review: a revocation reached by a dynamic name (``getattr``/``setattr`` with a
variable, ``exec``/``eval``, ``__dict__``); an object built at run time (``SimpleNamespace``
and the like) passed as ``sessions``; and a protocol method with a default body, which a
class that inherits the protocol gets without binding ``revoke_all`` itself (the protocols
only write ``...``).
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


def _protocol_names(tree: ast.Module) -> tuple[set[str], set[str]]:
    """Return the names bound to ``typing.Protocol`` and the names bound to ``typing``."""
    protocols: set[str] = set()
    modules: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module == "typing":
            protocols.update(a.asname or a.name for a in node.names if a.name == "Protocol")
        if isinstance(node, ast.Import):
            modules.update(a.asname or a.name for a in node.names if a.name == "typing")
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


def _class_bindings(body: list[ast.stmt]) -> list[tuple[ast.AST, str]]:
    """Return every name a class body binds in its own scope, with the binding node.

    Blocks such as ``if`` or ``try`` still bind class attributes, so they are entered; a
    function or a nested class has its own scope, so only its name counts.
    """
    found: list[tuple[ast.AST, str]] = []
    for stmt in body:
        if isinstance(stmt, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
            found.append((stmt, stmt.name))
            continue
        if isinstance(stmt, ast.Import | ast.ImportFrom):
            found += [(stmt, (a.asname or a.name).split(".")[0]) for a in stmt.names]
        found += [(stmt, t.id) for t in bound_targets(stmt) if isinstance(t, ast.Name)]
        found += [
            (node, node.target.id)
            for node in ast.walk(stmt)
            if isinstance(node, ast.NamedExpr) and isinstance(node.target, ast.Name)
        ]
        blocks = [getattr(stmt, field, None) for field in ("body", "orelse", "finalbody")]
        blocks += [h.body for h in getattr(stmt, "handlers", [])]
        blocks += [case.body for case in getattr(stmt, "cases", [])]
        for block in blocks:
            if isinstance(block, list):
                found += _class_bindings(block)
    return found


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
    protocols, modules = _protocol_names(tree)
    found = _attribute_findings(tree)
    for cls in ast.walk(tree):
        if not isinstance(cls, ast.ClassDef):
            continue
        if owner and (cls.name == "SessionService" or _lists_protocol(cls, protocols, modules)):
            continue
        found += [
            (node, f"defines {name} outside SessionService")
            for node, name in _class_bindings(cls.body)
            if name in _METHODS
        ]
    return found
