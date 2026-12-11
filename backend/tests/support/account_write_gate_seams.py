"""G6 of the account write gate check: no production code fills a test-only seam.

Split from ``account_write_gate_check.py`` to keep it within the 400-line limit
(backend-agent-rules B11). The account services build their own gate and take test
doubles only through constructor parameters that production code never passes (issue
#1017, system-design §service 自己建入口). G6 reads ``backend/app/`` with ``ast`` and
reports, by keyword name alone so a renamed class does not hide the call:

- a call passing ``gate=``, ``lock=``, ``pause=``, ``hasher=`` (``ReauthLimitService``
  excepted) or one of the write repositories' parameter names (``WRITE_REPOSITORIES``);
- ``**`` unpacking in a call to an account service (``SERVICES``, aliases included);
- assigning ``._gate`` or ``._lock`` anywhere but on ``self`` in an ``__init__``;
- assigning an attribute of, or calling ``setattr``/``delattr`` on, one of the four
  classes that cannot be subclassed (``SEALED``, aliases included).

Two forms are allowed and stay allowed: forwarding an ``__init__``'s own ``pause``
parameter as ``pause=pause`` (a service building its gate, the gate building its lock),
and the keyword exemptions in ``SEAM_EXEMPTIONS``, each with its reason.
"""

import ast
from pathlib import Path

__all__ = ["SEALED", "SEAM_EXEMPTIONS", "SERVICES", "WRITE_REPOSITORIES", "g6_findings"]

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


def _sets_private_seat(target: ast.expr, in_init: bool) -> bool:
    if not (isinstance(target, ast.Attribute) and target.attr in {"_gate", "_lock"}):
        return False
    on_self = isinstance(target.value, ast.Name) and target.value.id == "self"
    return not (in_init and on_self)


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
    if callee in {"setattr", "delattr"} and node.args:
        first = node.args[0]
        if isinstance(first, ast.Name) and first.id in sealed:
            found.append((node, f"changes {first.id} with {callee}"))
        if (
            len(node.args) > 1
            and isinstance(node.args[1], ast.Constant)
            and node.args[1].value in {"_gate", "_lock"}
        ):
            found.append((node, f"sets {node.args[1].value} with {callee}"))
    return found


def g6_findings(path: Path, tree: ast.Module) -> list[tuple[ast.AST, str]]:
    """Return every G6 finding in one parsed file of ``backend/app/``."""
    del path
    services = _aliases(tree, SERVICES)
    sealed = _aliases(tree, SEALED)
    scopes = _init_scopes(tree)
    found: list[tuple[ast.AST, str]] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            found += _call_findings(node, scopes, services, sealed)
        targets: list[ast.expr] = []
        if isinstance(node, ast.Assign):
            targets = list(node.targets)
        elif isinstance(node, ast.AnnAssign | ast.AugAssign):
            targets = [node.target]
        for target in targets:
            if _sets_private_seat(target, id(node) in scopes):
                found.append((node, f"replaces {getattr(target, 'attr', '')} after construction"))
            if (
                isinstance(target, ast.Attribute)
                and isinstance(target.value, ast.Name)
                and target.value.id in sealed
            ):
                found.append((node, f"changes {target.value.id}.{target.attr}"))
    return found
