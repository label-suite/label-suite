"""Types shared across authorization: the protocols data-holding modules implement.

``app.core`` imports no business module, so the permission matrix, the task memberships
and the step-4 business conditions are protocols here (``PermissionMatrixProvider``,
``TaskMembershipReader``, ``AccessCondition``); the modules holding the data implement
them and ``app.main`` puts the provider and the reader in ``app.state``. The values that
pass between those protocols and the authorizer (``ConditionKind``, ``MatrixLookup``,
``AccessContext``, ``AccessGrant``) live here too. Callers import every name from
``app.core.authz``, which re-exports them; this module keeps ``authz.py`` within the
400-line limit (backend-agent-rules B11).
"""

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Literal, Protocol
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.permissions import PermissionKey, PermissionLayer, TaskRole

__all__ = [
    "AccessCondition",
    "AccessContext",
    "AccessGrant",
    "ConditionKind",
    "MatrixLookup",
    "PermissionMatrixProvider",
    "TaskMembershipReader",
]

ConditionKind = Literal[
    "task_ownership", "task_state", "assignment", "reviewer_identity",
    "dataset_visibility", "answer_isolation", "acting_role",
]  # fmt: skip
"""Step-4 condition kinds; ``acting_role`` is reserved for conditions that depend on the
role the caller acts as (for example hiding test-set markers from an annotator)."""


@dataclass(frozen=True)
class MatrixLookup:
    """What one matrix read returned.

    Attributes:
        version: The matrix version, or ``None`` when the version row does not exist.
        cells: The requested roles' cells that exist, by role key; a missing role
            means its row is missing.
    """

    version: int | None
    cells: Mapping[str, bool]


@dataclass(frozen=True)
class AccessContext:
    """The input of a step-4 condition.

    Attributes:
        principal: The caller.
        key: The permission key that passed step 3.
        task_id: The task of a task-scoped operation, otherwise ``None``.
        effective_roles: The roles whose cells were checked.
        acting_role: The role the caller acts as, or ``None``.
    """

    principal: Principal
    key: PermissionKey
    task_id: UUID | None
    effective_roles: frozenset[str]
    acting_role: TaskRole | None


@dataclass(frozen=True)
class AccessGrant:
    """The result of a successful authorization, handed to the handler and service.

    Never part of a response schema.

    Attributes:
        principal: The caller.
        key: The permission key that was granted.
        task_id: The task of a task-scoped operation, otherwise ``None``.
        task_roles: All of the caller's active task roles in that task.
        effective_roles: The roles whose cells were checked: the system role, the
            union of the task roles, or only the acting role.
        acting_role: The role the caller acts as, or ``None``.
        matrix_version: The matrix version the decision was made on.
    """

    principal: Principal
    key: PermissionKey
    task_id: UUID | None
    task_roles: frozenset[TaskRole]
    effective_roles: frozenset[str]
    acting_role: TaskRole | None
    matrix_version: int


class PermissionMatrixProvider(Protocol):
    """Reads the permission matrix; implemented by the module that owns it."""

    async def lookup(
        self,
        db: AsyncSession,
        layer: PermissionLayer,
        key: PermissionKey,
        role_keys: frozenset[str],
    ) -> MatrixLookup:
        """Return the matrix version and the given roles' cells for one key.

        Implementations only read; they never write or commit.
        """
        ...


class TaskMembershipReader(Protocol):
    """Reads task memberships; implemented by the module that owns them."""

    async def active_roles(
        self, db: AsyncSession, task_id: UUID, user_id: UUID
    ) -> frozenset[TaskRole]:
        """Return the user's active roles in the task.

        Invited, disabled and removed memberships are not active, so they are not
        returned, and no member of an archived task holds an active role; a task the
        user has no role in, or that does not exist, gives an empty set. Implementations
        only read.
        """
        ...


class AccessCondition(Protocol):
    """One step-4 condition; implemented by the module that holds its data."""

    @property
    def kind(self) -> ConditionKind:
        """The kind of condition."""
        ...

    async def check(self, context: AccessContext, db: AsyncSession) -> None:
        """Return when the condition holds; otherwise raise.

        Raises:
            NotFoundError: When the resource is not visible to the caller.
            AppError: The condition's own error when the resource is visible but the
                operation is not allowed in its current state.
        """
        ...
