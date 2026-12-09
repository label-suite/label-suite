"""Data access of the admin module (backend-agent-rules B1, B4, B5).

``AdminRolePermissionRepository`` reads and conditionally updates the role permission
matrix through SQLAlchemy; ``RoleMatrixChangeRepository`` reads the matrix's own audit
records from ``audit_events`` (``core`` only writes them; the reading module queries the
table itself). Neither commits: the service that owns the transaction does.
"""

from datetime import datetime
from typing import Any, cast

from sqlalchemy import ColumnElement, CursorResult, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.core.permissions import PermissionLayer
from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion

__all__ = [
    "MATRIX_AUDIT_ACTION",
    "MATRIX_TARGET_ID",
    "MATRIX_TARGET_TYPE",
    "AdminRolePermissionRepository",
    "MatrixRow",
    "RoleMatrixChangeRepository",
]

MATRIX_AUDIT_ACTION = "role_permission.updated"
"""The audit action a save with a difference writes."""

MATRIX_TARGET_TYPE = "role_permission_matrix"
"""The audit ``target_type`` of the matrix."""

MATRIX_TARGET_ID = "1"
"""The version row's ``id``: the one matrix every record of a save is about."""

type MatrixRow = tuple[str, str, str, bool]
"""One stored cell as read: ``(role_type, role_key, permission_key, allowed)``."""


def _one_row(result: object) -> bool:
    """Return whether an ``UPDATE`` changed exactly one row."""
    return int(cast("CursorResult[Any]", result).rowcount) == 1


class AdminRolePermissionRepository:
    """Reads and updates ``admin_role_permission`` and ``admin_role_permission_version``.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_version(self) -> int | None:
        """Return the matrix version, or ``None`` when the version row does not exist."""
        result = await self._session.execute(select(AdminRolePermissionVersion.version))
        return result.scalar_one_or_none()

    async def cells_for(
        self, layer: PermissionLayer, key: str, role_keys: frozenset[str]
    ) -> dict[str, bool]:
        """Return the existing cells of one key for the given roles of one layer.

        Args:
            layer: The role layer (``role_type``) of the cells.
            key: The permission key.
            role_keys: The roles whose cells are wanted; an empty set reads nothing.

        Returns:
            ``role_key`` -> ``allowed`` for every requested role that has a row; a role
            without a row is absent, never filled in.
        """
        if not role_keys:
            return {}
        result = await self._session.execute(
            select(AdminRolePermission.role_key, AdminRolePermission.allowed).where(
                AdminRolePermission.role_type == layer,
                AdminRolePermission.permission_key == key,
                AdminRolePermission.role_key.in_(sorted(role_keys)),
            )
        )
        return {role_key: bool(allowed) for role_key, allowed in result}

    async def all_cells(self) -> list[MatrixRow]:
        """Return every stored row, whatever its key or role, in primary-key order."""
        result = await self._session.execute(
            select(
                AdminRolePermission.role_type,
                AdminRolePermission.role_key,
                AdminRolePermission.permission_key,
                AdminRolePermission.allowed,
            ).order_by(
                AdminRolePermission.role_type,
                AdminRolePermission.role_key,
                AdminRolePermission.permission_key,
            )
        )
        return [
            (role_type, role_key, key, bool(allowed))
            for role_type, role_key, key, allowed in result
        ]

    async def lock_version(self, expected: int) -> bool:
        """Lock the version row if it still holds ``expected``; return whether it did.

        Assigns ``updated_at`` to itself, so nothing changes but the row is locked until
        the transaction ends: a row lock on PostgreSQL, the database write lock on
        SQLite. ``False`` means the version differs or the row is missing.
        """
        version = AdminRolePermissionVersion
        result = await self._session.execute(
            update(version)
            .where(version.id == 1, version.version == expected)
            .values(updated_at=version.updated_at)
            .execution_options(synchronize_session=False)
        )
        return _one_row(result)

    async def set_allowed(
        self, role_type: str, role_key: str, permission_key: str, allowed: bool, now: datetime
    ) -> bool:
        """Set one existing cell's value; return whether exactly that row changed."""
        cell = AdminRolePermission
        result = await self._session.execute(
            update(cell)
            .where(
                cell.role_type == role_type,
                cell.role_key == role_key,
                cell.permission_key == permission_key,
            )
            .values(allowed=allowed, updated_at=now)
            .execution_options(synchronize_session=False)
        )
        return _one_row(result)

    async def bump_version(self, expected: int, now: datetime) -> bool:
        """Raise the version from ``expected`` by one; return whether it did."""
        version = AdminRolePermissionVersion
        result = await self._session.execute(
            update(version)
            .where(version.id == 1, version.version == expected)
            .values(version=expected + 1, updated_at=now)
            .execution_options(synchronize_session=False)
        )
        return _one_row(result)


def _matrix_changes() -> tuple[ColumnElement[bool], ...]:
    return (
        AuditEvent.action == MATRIX_AUDIT_ACTION,
        AuditEvent.target_type == MATRIX_TARGET_TYPE,
        AuditEvent.target_id == MATRIX_TARGET_ID,
    )


class RoleMatrixChangeRepository:
    """Pages through the matrix's ``role_permission.updated`` records; never writes.

    Reads through the ``(target_type, target_id, occurred_at)`` index and joins no other
    table: the actor's name comes from the account module.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def page(self, limit: int, offset: int) -> list[AuditEvent]:
        """Return one page of records, newest first, ``id`` descending on a tie."""
        result = await self._session.execute(
            select(AuditEvent)
            .where(*_matrix_changes())
            .order_by(AuditEvent.occurred_at.desc(), AuditEvent.id.desc())
            .limit(limit)
            .offset(offset)
        )
        return list(result.scalars())

    async def count(self) -> int:
        """Return how many records there are."""
        result = await self._session.execute(
            select(func.count()).select_from(AuditEvent).where(*_matrix_changes())
        )
        return int(result.scalar_one())
