"""What the caller may do: authorization steps 2b, 3 and 4 (authz-steps-3-4 design D1).

``require_permission`` is the dependency an endpoint that needs a permission declares;
it runs after ``get_current_principal`` (steps 1 and 2) and hands the handler an
``AccessGrant``. ``Authorizer`` decides in a fixed order and stops at the first step
that fails; there is no default allow (security-agent-rules S3):

- 2b, task-scoped operations only: the caller's active task roles, read through the
  ``TaskMembershipReader``. None, or an acting role the caller does not hold, is
  ``NotFoundError``, so a non-member cannot tell whether the task exists.
- 3a-3d: the key is whitelisted and enabled, its layer matches the operation's scope,
  the matrix version row exists, and every effective role's cell exists with at least
  one on. "On" is the intersection of the stored value and the key's PRD ceiling
  (``PermissionSpec.ceiling``): a cell outside the ceiling is off whatever the matrix
  stores. Every refusal is the same ``PermissionDeniedError`` (``403``).
- 4: the declared conditions, in order; each raises its own error.
  ``GroundTruthBarrier`` is the answer-isolation condition and refuses everyone.

``app.core`` imports no business module, so the matrix, the task memberships and the
business conditions are protocols in ``app.core.authz_types``, re-exported here with the
values passed between them; the modules holding the data implement them and ``app.main``
puts the provider and the reader in ``app.state``. Nothing is cached.
"""

from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass
from types import MappingProxyType
from uuid import UUID

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal, get_current_principal
from app.core.authz_types import (
    AccessCondition,
    AccessContext,
    AccessGrant,
    ConditionKind,
    MatrixLookup,
    PermissionMatrixProvider,
    TaskMembershipReader,
)
from app.core.db import get_db
from app.core.errors import AppError, NotFoundError
from app.core.permissions import (
    PERMISSION_REGISTRY,
    SYSTEM_ROLES,
    TASK_ROLES,
    PermissionKey,
    PermissionSpec,
    TaskRole,
)

__all__ = [
    "AccessCondition",
    "AccessContext",
    "AccessGrant",
    "Authorizer",
    "ConditionKind",
    "GroundTruthBarrier",
    "MatrixLookup",
    "PermissionDeniedError",
    "PermissionMatrixProvider",
    "TaskMembershipReader",
    "get_authorizer",
    "TaskCells",
    "require_permission",
]


class PermissionDeniedError(AppError):
    """``403``: step 3 refused; the same response for every reason, with no params."""

    status_code = 403
    code = "PERMISSION_DENIED"
    message_key = "common.permission_denied"


@dataclass(frozen=True)
class GroundTruthBarrier:
    """The answer-isolation condition: reading ground truth is closed to every caller.

    Only the authorised scoring process reads ground truth, and it does not go through
    request authorization, so no role and no matrix setting can open this.
    """

    kind: ConditionKind = "answer_isolation"

    async def check(self, context: AccessContext, db: AsyncSession) -> None:
        """Always refuse with the plain not-found error, which does not hint at answers.

        Raises:
            NotFoundError: Always.
        """
        raise NotFoundError


_EMPTY: Mapping[str, bool] = MappingProxyType({})


@dataclass(frozen=True)
class TaskCells:
    """One task-layer key's cells as one request read them (``Authorizer.task_cells``).

    It lives only in the request that read it: it is not kept across requests and none of
    its fields goes into a response.

    Attributes:
        key: The permission key asked about.
        version: The matrix version, or ``None`` when it is missing or the key cannot be
            granted.
        cells: The stored cells of the three task roles that exist, by role key.
        ceiling: The key's PRD ceiling, by role key; empty when the key cannot be granted.
    """

    key: str
    version: int | None
    cells: Mapping[str, bool]
    ceiling: Mapping[str, bool]

    def allows(self, roles: frozenset[TaskRole], *, acting_role: TaskRole | None = None) -> bool:
        """Return whether step 3 would pass for these effective roles in one task.

        Args:
            roles: The caller's effective roles in the task, as this request read them.
            acting_role: The role the caller acts as, or ``None`` for the union.

        Returns:
            ``False`` without an effective role, for an acting role the caller does not
            hold, or when the cell rule of step 3 fails; otherwise ``True``.
        """
        if not roles or (acting_role is not None and acting_role not in roles):
            return False
        role_keys = frozenset(roles) if acting_role is None else frozenset({acting_role})
        return _cells_pass(role_keys, self.version, self.cells, self.ceiling)


class Authorizer:
    """Decides steps 2b, 3 and 4 for one request; reads only, never commits."""

    def __init__(
        self, matrix: PermissionMatrixProvider, memberships: TaskMembershipReader | None = None
    ) -> None:
        """Create the authorizer from a matrix provider and an optional membership reader.

        Without a reader, a task-scoped operation is a wiring error (``RuntimeError``).
        """
        self._matrix = matrix
        self._memberships = memberships

    async def authorize(
        self,
        principal: Principal,
        key: PermissionKey,
        db: AsyncSession,
        *,
        task_id: UUID | None = None,
        acting_role: TaskRole | None = None,
        conditions: Sequence[AccessCondition] = (),
    ) -> AccessGrant:
        """Run steps 2b, 3 and 4 in order and return the grant.

        Args:
            principal: The caller from steps 1 and 2.
            key: The operation's permission key.
            db: The request's session; only read.
            task_id: The task of a task-scoped operation, or ``None``.
            acting_role: The role the caller acts as, or ``None`` for the union.
            conditions: The step-4 conditions, run in order after the cell passes.

        Returns:
            The grant, with the effective roles and the matrix version.

        Raises:
            NotFoundError: No active role in the task, or the acting role is not one of
                them; or a condition found the resource hidden.
            PermissionDeniedError: Step 3 refused.
            AppError: A condition's own error.
            RuntimeError: A task-scoped operation without a membership reader.
        """
        task_roles: frozenset[TaskRole] = frozenset()
        if task_id is not None:
            task_roles = await self._task_roles(principal, task_id, db)
            if acting_role is not None and acting_role not in task_roles:
                raise NotFoundError
        spec = self._resolve_spec(key, task_scoped=task_id is not None)
        if spec.layer == "system":
            role_keys: frozenset[str] = frozenset({principal.role})
        elif acting_role is not None:
            role_keys = frozenset({acting_role})
        else:
            role_keys = frozenset(task_roles)
        lookup = await self._matrix.lookup(db, spec.layer, spec.key, role_keys)
        version = self._require_cell(role_keys, lookup, spec.ceiling)
        grant = AccessGrant(
            principal=principal,
            key=spec.key,
            task_id=task_id,
            task_roles=task_roles,
            effective_roles=role_keys,
            acting_role=acting_role,
            matrix_version=version,
        )
        await self.check_conditions(grant, conditions, db)
        return grant

    async def allows_system_role(self, key: PermissionKey, role: str, db: AsyncSession) -> bool:
        """Report whether a system role's cell for a platform-layer key is on.

        It applies the same rules as step 3 (the key is whitelisted and enabled, its layer
        is ``system``, the matrix version row exists, the role's cell exists and is on
        inside the PRD ceiling), but
        a closed or missing cell is ``False`` instead of ``PermissionDeniedError``, because
        the caller wants a boolean and not a refusal. A role that is not a system role has
        no cell, so it is ``False`` too. Nothing is written and nothing is committed.

        Args:
            key: The platform-layer permission key.
            role: The system role key of the account being asked about.
            db: The request's session; only read.

        Returns:
            ``True`` only when the cell is on.

        Raises:
            Exception: Whatever the matrix provider raises, unchanged; a failed read is a
                server fault and must not look like a closed cell.
        """
        if role not in SYSTEM_ROLES:
            return False
        try:
            spec = self._resolve_spec(key, task_scoped=False)
        except PermissionDeniedError:
            return False
        role_keys = frozenset({role})
        lookup = await self._matrix.lookup(db, "system", key, role_keys)
        return _cells_pass(role_keys, lookup.version, lookup.cells, spec.ceiling)

    async def task_cells(self, key: PermissionKey, db: AsyncSession) -> TaskCells:
        """Read one task-layer key's cells for the three task roles, for a per-task report.

        The caller then decides each task with ``TaskCells.allows`` and the effective roles
        it already read, so a page of tasks costs one matrix read. A key that is not
        whitelisted, is pending or is not task-layer reads nothing and gives cells that
        are always ``False``. Nothing is written and nothing is committed.

        Args:
            key: The task-layer permission key.
            db: The request's session; only read.

        Returns:
            The cells read, with the key's PRD ceiling; never part of a response.

        Raises:
            Exception: Whatever the matrix provider raises, unchanged; a failed read is a
                server fault and must not look like a closed cell.
        """
        spec = PERMISSION_REGISTRY.get(key)
        if spec is None or not spec.enabled or spec.layer != "task":
            return TaskCells(key=str(key), version=None, cells=_EMPTY, ceiling=_EMPTY)
        lookup = await self._matrix.lookup(db, "task", spec.key, frozenset(TASK_ROLES))
        return TaskCells(
            key=str(spec.key),
            version=lookup.version,
            cells=MappingProxyType(dict(lookup.cells)),
            ceiling=spec.ceiling,
        )

    async def check_conditions(
        self, grant: AccessGrant, conditions: Sequence[AccessCondition], db: AsyncSession
    ) -> None:
        """Run step-4 conditions for an existing grant, in order.

        A service calls this before touching a record that a condition needs to see.

        Raises:
            NotFoundError: A condition found the resource hidden.
            AppError: A condition's own error.
        """
        context = AccessContext(
            principal=grant.principal,
            key=grant.key,
            task_id=grant.task_id,
            effective_roles=grant.effective_roles,
            acting_role=grant.acting_role,
        )
        for condition in conditions:
            await condition.check(context, db)

    async def _task_roles(
        self, principal: Principal, task_id: UUID, db: AsyncSession
    ) -> frozenset[TaskRole]:
        if self._memberships is None:
            raise RuntimeError("a task-scoped operation needs app.state.task_membership_reader")
        roles = await self._memberships.active_roles(db, task_id, principal.user_id)
        if not roles:
            raise NotFoundError
        return roles

    @staticmethod
    def _resolve_spec(key: PermissionKey, *, task_scoped: bool) -> PermissionSpec:
        spec = PERMISSION_REGISTRY.get(key)
        if spec is None or not spec.enabled:
            raise PermissionDeniedError
        if (spec.layer == "task") != task_scoped:
            raise PermissionDeniedError
        return spec

    @staticmethod
    def _require_cell(
        role_keys: frozenset[str], lookup: MatrixLookup, ceiling: Mapping[str, bool]
    ) -> int:
        if lookup.version is None or not _cells_pass(
            role_keys, lookup.version, lookup.cells, ceiling
        ):
            raise PermissionDeniedError
        return lookup.version


def _cells_pass(
    role_keys: frozenset[str],
    version: int | None,
    cells: Mapping[str, bool],
    ceiling: Mapping[str, bool],
) -> bool:
    """Return whether step 3 passes for the effective roles: the one cell rule.

    It passes when the version row exists, every role has a stored cell, and at least one
    role's cell is stored on and inside the PRD ceiling. A role missing from ``ceiling`` is
    outside it. No effective role never passes.
    """
    if version is None or any(role not in cells for role in role_keys):
        return False
    return any(cells[role] and ceiling.get(role, False) for role in role_keys)


def get_authorizer(request: Request) -> Authorizer:
    """Build the request's ``Authorizer`` from ``app.state``.

    Use it as ``Depends(get_authorizer)`` where code needs to ask about a cell without
    being refused (``Authorizer.allows_system_role``); ``require_permission`` builds its
    authorizer the same way. Nothing is cached, so each request reads the matrix afresh.

    Args:
        request: The current request.

    Returns:
        An ``Authorizer`` over ``app.state.permission_matrix_provider`` and, when set,
        ``app.state.task_membership_reader``.

    Raises:
        RuntimeError: ``app.state.permission_matrix_provider`` is not set.
    """
    state = request.app.state
    matrix: PermissionMatrixProvider | None = getattr(state, "permission_matrix_provider", None)
    if matrix is None:
        raise RuntimeError("app.state.permission_matrix_provider is required")
    memberships: TaskMembershipReader | None = getattr(state, "task_membership_reader", None)
    return Authorizer(matrix, memberships)


def require_permission(
    key: PermissionKey,
    *,
    task_id_param: str | None = None,
    acting_role_param: str | None = None,
    conditions: Sequence[AccessCondition] = (),
) -> Callable[..., Awaitable[AccessGrant]]:
    """Build the FastAPI dependency that authorizes one operation.

    Use it as ``grant: AccessGrant = Depends(require_permission(...))``. The task ID
    and the acting role are read only from the named path parameters, never from the
    query or the body. Each request builds an ``Authorizer`` from
    ``app.state.permission_matrix_provider`` and ``app.state.task_membership_reader``.

    Args:
        key: The operation's permission key.
        task_id_param: The path parameter holding the task ID of a task-scoped
            operation, or ``None`` for a platform-layer operation.
        acting_role_param: The path parameter holding the acting role, or ``None``.
        conditions: The step-4 conditions of the operation.

    Returns:
        The dependency; it returns the ``AccessGrant``.

    Raises:
        ValueError: ``acting_role_param`` without ``task_id_param``.

    The dependency raises ``NotFoundError`` for a path value it cannot convert (not a
    UUID, not a task role) and what ``Authorizer.authorize`` raises; ``RuntimeError``
    for a missing provider, reader (task-scoped only) or declared path parameter.
    """
    if acting_role_param is not None and task_id_param is None:
        raise ValueError("acting_role_param requires task_id_param")
    declared = tuple(conditions)

    async def dependency(
        request: Request,
        principal: Principal = Depends(get_current_principal),  # noqa: B008 - FastAPI dependency
        db: AsyncSession = Depends(get_db),  # noqa: B008 - FastAPI dependency
    ) -> AccessGrant:
        authorizer = get_authorizer(request)
        if task_id_param is not None and authorizer._memberships is None:  # noqa: SLF001 - same module
            raise RuntimeError("a task-scoped operation needs app.state.task_membership_reader")
        task_id = _task_id(request, task_id_param)
        acting_role = _acting_role(request, acting_role_param)
        return await authorizer.authorize(
            principal, key, db, task_id=task_id, acting_role=acting_role, conditions=declared
        )

    return dependency


def _path_value(request: Request, name: str) -> str:
    if name not in request.path_params:
        raise RuntimeError(f"path parameter {name!r} is not in the route")
    return str(request.path_params[name])


def _task_id(request: Request, name: str | None) -> UUID | None:
    try:
        return None if name is None else UUID(_path_value(request, name))
    except ValueError:
        raise NotFoundError from None


def _acting_role(request: Request, name: str | None) -> TaskRole | None:
    if name is None:
        return None
    value = _path_value(request, name)
    role = next((role for role in TASK_ROLES if role == value), None)
    if role is None:
        raise NotFoundError
    return role
