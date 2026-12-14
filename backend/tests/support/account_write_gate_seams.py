"""G6 of the account write gate check: no production code fills a test-only seam.

Split from ``account_write_gate_check.py`` to keep it within the 400-line limit
(backend-agent-rules B11). The account services build their own gate and take test
doubles only through constructor parameters that production code never passes (issue
#1017, system-design §service 自己建入口). G6 reads ``backend/app/`` with ``ast`` and
reports, by keyword name alone so a renamed class does not hide the call:

- a call passing ``gate=``, ``lock=``, ``pause=``, ``hasher=`` (``ReauthLimitService``
  excepted) or one of the write repositories' parameter names (``WRITE_REPOSITORIES``);
- ``**`` unpacking in a call to an account service (``SERVICES``, aliases included);
- assigning ``._gate`` or ``._lock`` (tuple, list and starred targets, loops, ``with … as``
  and comprehensions included) anywhere but on ``self`` in the ``__init__`` of the
  class that owns it, found by its ``ClassDef`` name and its full path (``SEATS``): a
  subclass's ``__init__``, a class of the same name elsewhere and any other class count;
  ``setattr``/``delattr``, ``object.__setattr__``/``__delattr__`` and
  ``type.__setattr__``/``__delattr__`` naming ``_gate`` or ``_lock`` count too, and so
  does ``del x._gate`` (``del x._lock`` in the account module): a class attribute
  ``_gate`` would show through once the instance's is gone.
  The assignment check for ``_lock`` covers only ``app/modules/account/``, where the gates
  live and their runtime ``__setattr__`` already binds ``_lock`` once; other classes
  (``app/core``) hold their own threading ``_lock``. ``_gate`` is checked everywhere;
- assigning an attribute of, or calling ``setattr``/``delattr`` on, one of the four
  classes that cannot be subclassed (``SEALED``, aliases included);
- a class whose own body defines ``revoke_all`` or ``revoke_others``, so no other object in
  ``app/`` can stand in for the session service where a service takes the revocation
  interface. Only ``app/modules/account/service/session.py`` (``REVOCATION_OWNER``, full
  path) is exempt, and only for its ``SessionService`` and for a class whose own bases
  list ``typing.Protocol`` directly (``Protocol`` from ``from typing import Protocol``, or
  ``typing.Protocol``); a class that inherits one of those interfaces is not exempt;
- a class that subclasses one of the 18 services (aliases and ``import … as`` included).
  This item also runs over ``backend/tests/`` (``subclasses_only``); the others read
  ``backend/app/`` only.

Two forms are allowed and stay allowed: forwarding an ``__init__``'s own ``pause``
parameter as ``pause=pause`` (a service building its gate, the gate building its lock),
and the keyword exemptions in ``SEAM_EXEMPTIONS``, each with its reason.
"""

import ast
from pathlib import Path

__all__ = [
    "REVOCATION_OWNER",
    "SEALED",
    "SEATS",
    "SEAM_EXEMPTIONS",
    "SERVICES",
    "WRITE_REPOSITORIES",
    "g6_findings",
]

_SERVICE_DIR = Path(__file__).resolve().parents[2] / "app" / "modules" / "account" / "service"

SERVICES = frozenset(
    {
        "ProfileService",
        "NotificationPreferenceService",
        "EmailChangeService",
        "EmailChangeVerificationService",
        "GoogleLoginService",
        "GoogleLinkService",
        "GoogleAccountChangeService",
        "PasswordLoginService",
        "PasswordChangeService",
        "PasswordResetService",
        "PasswordLinkService",
        "RegistrationService",
        "SessionService",
        "UserAdminService",
        "UserDeletionService",
        "UserInvitationService",
        "AvatarReclaimService",
        "AvatarOrphanSweepService",
    }
)
"""The 18 account services that build their own gate."""

_SERVICE_FILES = {
    "ProfileService": "profile.py",
    "NotificationPreferenceService": "notification_preferences.py",
    "EmailChangeService": "email_change.py",
    "EmailChangeVerificationService": "email_change_verification.py",
    "GoogleLoginService": "google.py",
    "GoogleLinkService": "google_link.py",
    "GoogleAccountChangeService": "google_change.py",
    "PasswordLoginService": "login.py",
    "PasswordChangeService": "password_change.py",
    "PasswordResetService": "password_reset.py",
    "PasswordLinkService": "password_link.py",
    "RegistrationService": "registration.py",
    "SessionService": "session.py",
    "UserAdminService": "user_admin.py",
    "UserDeletionService": "user_deletion.py",
    "UserInvitationService": "user_invitation.py",
    "AvatarReclaimService": "avatar_reclaim.py",
    "AvatarOrphanSweepService": "avatar_orphan_sweep.py",
}

SEATS: dict[tuple[str, Path], str] = {
    **{(name, _SERVICE_DIR / file): "_gate" for name, file in _SERVICE_FILES.items()},
    ("AccountWriteGate", _SERVICE_DIR / "account_gate.py"): "_lock",
    ("SyncAccountWriteGate", _SERVICE_DIR / "account_gate.py"): "_lock",
}
"""``(class name, full path)`` of each class whose own ``__init__`` binds the attribute."""

REVOCATION_OWNER = _SERVICE_DIR / "session.py"
"""The one full path whose ``SessionService`` and protocols may define a revocation method."""

_REVOCATION_METHODS = frozenset({"revoke_all", "revoke_others"})

SEALED = frozenset(
    {"AccountWriteGate", "SyncAccountWriteGate", "AccountRowLock", "SyncAccountRowLock"}
)
"""The classes that cannot be subclassed; their attributes are not changed either."""

WRITE_REPOSITORIES = frozenset(
    {
        "users",
        "managed",
        "tokens",
        "email_changes",
        "requests",
        "preferences",
        "avatar_reclaims",
        "deletion_requests",
        "changes",
        "refresh_tokens",
        "repository",
    }
)
"""The constructor parameters through which a service takes a write repository."""

_SEAM_KEYWORDS = frozenset({"gate", "lock", "pause", "hasher"}) | WRITE_REPOSITORIES

SEAM_EXEMPTIONS: dict[tuple[str, str], str] = {
    ("AccountChangeData", "changes"): "a response schema's field, not a service's repository",
    ("ReauthLimitService", "hasher"): "the re-authentication limit verifies with its own hasher",
}
"""Calls whose keyword is not a seam: ``(callee name, keyword)`` with the reason."""


def _callee(node: ast.Call) -> str | None:
    func = node.func
    if isinstance(func, ast.Name):
        return func.id
    return func.attr if isinstance(func, ast.Attribute) else None


def _aliases(tree: ast.Module, names: frozenset[str]) -> set[str]:
    """Return ``names`` plus every plain name assigned one of them (``G = ProfileService``)."""
    found = set(names)
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom | ast.Import):
            found.update(
                a.asname for a in node.names if a.asname and a.name.split(".")[-1] in names
            )
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Name | ast.Attribute):
            value = node.value.id if isinstance(node.value, ast.Name) else node.value.attr
            if value in found:
                found.update(t.id for t in node.targets if isinstance(t, ast.Name))
    return found


def _forwarded_pause(keyword: ast.keyword, init_params: set[str]) -> bool:
    return (
        keyword.arg == "pause"
        and isinstance(keyword.value, ast.Name)
        and keyword.value.id == "pause"
        and "pause" in init_params
    )


def _init_scopes(tree: ast.Module) -> dict[int, set[str]]:
    """Map each node inside an ``__init__`` to that ``__init__``'s parameter names."""
    scopes: dict[int, set[str]] = {}
    for func in ast.walk(tree):
        if isinstance(func, ast.FunctionDef | ast.AsyncFunctionDef) and func.name == "__init__":
            params = {a.arg for a in (*func.args.args, *func.args.kwonlyargs)}
            for node in ast.walk(func):
                scopes[id(node)] = params
    return scopes


def _seat_inits(path: Path, tree: ast.Module) -> set[int]:
    """Return the ids of the nodes inside each ``__init__`` that may bind its own seat."""
    allowed: set[int] = set()
    here = path.resolve()
    for cls in tree.body:
        if not isinstance(cls, ast.ClassDef):
            continue
        seat = next((a for (n, p), a in SEATS.items() if n == cls.name and p == here), None)
        for func in cls.body:
            if seat and isinstance(func, ast.FunctionDef) and func.name == "__init__":
                allowed.update(
                    id(node)
                    for node in ast.walk(func)
                    if isinstance(node, ast.Assign | ast.AnnAssign) and _binds(node, seat)
                )
    return allowed


def _binds(node: ast.Assign | ast.AnnAssign, seat: str) -> bool:
    targets = node.targets if isinstance(node, ast.Assign) else [node.target]
    return all(
        isinstance(t, ast.Attribute)
        and t.attr == seat
        and isinstance(t.value, ast.Name)
        and t.value.id == "self"
        for t in targets
    )


def _sets_private_seat(target: ast.expr, in_account: bool) -> bool:
    """``_gate`` anywhere; ``_lock`` only in the account module, where the gates live."""
    if not isinstance(target, ast.Attribute):
        return False
    return target.attr == "_gate" or (target.attr == "_lock" and in_account)


def _leaves(target: ast.expr) -> list[ast.expr]:
    """Return the targets inside ``target``, through tuples, lists and starred names."""
    if isinstance(target, ast.Tuple | ast.List):
        return [leaf for item in target.elts for leaf in _leaves(item)]
    if isinstance(target, ast.Starred):
        return _leaves(target.value)
    return [target]


def _bound_targets(node: ast.AST) -> list[ast.expr]:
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
    return [leaf for root in roots for leaf in _leaves(root)]


def _subclass_findings(tree: ast.Module, services: set[str]) -> list[tuple[ast.AST, str]]:
    found: list[tuple[ast.AST, str]] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.ClassDef):
            for base in node.bases:
                name = base.id if isinstance(base, ast.Name) else getattr(base, "attr", None)
                if name in services:
                    found.append((node, f"subclasses the account service {name}"))
    return found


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


def _revocation_findings(path: Path, tree: ast.Module) -> list[tuple[ast.AST, str]]:
    owner = path.resolve() == REVOCATION_OWNER
    protocols, modules = _protocol_names(tree)
    found: list[tuple[ast.AST, str]] = []
    for cls in ast.walk(tree):
        if not isinstance(cls, ast.ClassDef):
            continue
        if owner and (cls.name == "SessionService" or _lists_protocol(cls, protocols, modules)):
            continue
        found += [
            (func, f"defines {func.name} outside SessionService")
            for func in cls.body
            if isinstance(func, ast.FunctionDef | ast.AsyncFunctionDef)
            and func.name in _REVOCATION_METHODS
        ]
    return found


def _call_findings(
    node: ast.Call, scopes: dict[int, set[str]], services: set[str], sealed: set[str]
) -> list[tuple[ast.AST, str]]:
    found: list[tuple[ast.AST, str]] = []
    callee = _callee(node)
    for keyword in node.keywords:
        if keyword.arg is None:
            if callee in services:
                found.append((node, "unpacks ** into an account service"))
            continue
        if keyword.arg not in _SEAM_KEYWORDS or (callee or "", keyword.arg) in SEAM_EXEMPTIONS:
            continue
        if _forwarded_pause(keyword, scopes.get(id(node), set())):
            continue
        found.append((node, f"passes {keyword.arg}=, a seam only tests may fill"))
    object_setattr = (
        isinstance(node.func, ast.Attribute)
        and node.func.attr in {"__setattr__", "__delattr__"}
        and isinstance(node.func.value, ast.Name)
        and node.func.value.id in {"object", "type"}
    )
    if (object_setattr or callee in {"setattr", "delattr"}) and node.args:
        first = node.args[0]
        if not object_setattr and isinstance(first, ast.Name) and first.id in sealed:
            found.append((node, f"changes {first.id} with {callee}"))
        if (
            len(node.args) > 1
            and isinstance(node.args[1], ast.Constant)
            and node.args[1].value in {"_gate", "_lock"}
        ):
            found.append((node, f"sets {node.args[1].value} with {callee}"))
    return found


def g6_findings(
    path: Path,
    tree: ast.Module,
    *,
    subclasses_only: bool = False,
    account_root: Path = _SERVICE_DIR.parent,
) -> list[tuple[ast.AST, str]]:
    """Return every G6 finding in one parsed file.

    Args:
        path: The file's path; a seat is allowed only in its owner's full path.
        tree: The parsed file.
        subclasses_only: Report only subclasses of the services, for ``backend/tests/``.
        account_root: Where ``_lock`` assignments are checked; tests point it at a sample.
    """
    services = _aliases(tree, SERVICES)
    found = _subclass_findings(tree, services)
    if subclasses_only:
        return found
    found += _revocation_findings(path, tree)
    sealed = _aliases(tree, SEALED)
    scopes = _init_scopes(tree)
    seated = _seat_inits(path, tree)
    in_account = path.resolve().is_relative_to(account_root.resolve())
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            found += _call_findings(node, scopes, services, sealed)
        if isinstance(node, ast.Delete):
            found += [
                (node, f"deletes {t.attr}")
                for root in node.targets
                for t in _leaves(root)
                if isinstance(t, ast.Attribute) and _sets_private_seat(t, in_account)
            ]
        for target in _bound_targets(node):
            if _sets_private_seat(target, in_account) and id(node) not in seated:
                found.append((node, f"replaces {getattr(target, 'attr', '')} after construction"))
            if (
                isinstance(target, ast.Attribute)
                and isinstance(target.value, ast.Name)
                and target.value.id in sealed
            ):
                found.append((node, f"changes {target.value.id}.{target.attr}"))
    return found
