"""Reading and saving the role permission matrix (spec 06-02; role-settings design D1-D6).

``RoleSettingsService`` reads the whole stored matrix and refuses it as a whole when it
cannot be trusted (``409 ADMIN_ROLE_MATRIX_STORED_INVALID``, one WARNING with counts only,
nothing written). The version row going missing after authorization is refused like
authorization step 3 refuses it: ``403 PERMISSION_DENIED`` with one WARNING (Q9).
"""

import logging
from collections.abc import Mapping
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import PermissionDeniedError
from app.core.db import get_db
from app.core.permissions import PERMISSION_REGISTRY, PermissionKey
from app.modules.admin.repository import AdminRolePermissionRepository
from app.modules.admin.schemas import (
    PermissionKeyData,
    RoleMatrixCellData,
    RoleMatrixData,
    RoleMatrixRoleData,
)
from app.modules.admin.service.errors import RoleMatrixStoredInvalidError
from app.modules.admin.service.matrix_rules import (
    MATRIX_ROLES,
    ROLE_LAYERS,
    CellRef,
    StoredCell,
    StoredCheck,
    check_stored,
    display_order,
    ordered_keys,
)

__all__ = ["RoleSettingsService", "get_role_settings_service"]

logger = logging.getLogger(__name__)


def _matrix_data(version: int, cells: Mapping[CellRef, bool]) -> RoleMatrixData:
    """Build the response shape of a trusted matrix, every list in display order.

    A trusted matrix holds whitelisted keys and the five roles only, so every key and
    role converts.
    """
    ordered = sorted(cells.items(), key=lambda item: display_order(*item[0]))
    return RoleMatrixData(
        version=version,
        roles=[RoleMatrixRoleData(key=role, layer=layer) for role, layer in ROLE_LAYERS.items()],
        keys=[
            PermissionKeyData(
                key=spec.key.value, layer=spec.layer, section=spec.section, enabled=spec.enabled
            )
            for spec in ordered_keys()
        ],
        cells=[
            RoleMatrixCellData(
                role_key=MATRIX_ROLES[role],
                permission_key=key,
                allowed=allowed,
                fixed=role in PERMISSION_REGISTRY[PermissionKey(key)].fixed,
            )
            for (role, key), allowed in ordered
        ],
    )


def _log_untrusted(check: StoredCheck) -> None:
    logger.warning(
        "roleMatrix=stored_invalid unknownKeys=%d fixedCells=%d missing=%d misplaced=%d",
        check.unknown_keys,
        check.fixed_violations,
        check.missing,
        check.misplaced,
    )


def _version_missing() -> PermissionDeniedError:
    logger.warning("roleMatrix=version_missing")
    return PermissionDeniedError(already_logged=True)


class RoleSettingsService:
    """Reads the role permission matrix for the role settings page.

    Args:
        db: The request's session.
        matrix: The matrix repository; one over ``db`` when ``None``.
    """

    def __init__(
        self, db: AsyncSession, *, matrix: AdminRolePermissionRepository | None = None
    ) -> None:
        self._db = db
        self._matrix = matrix or AdminRolePermissionRepository(db)

    async def _trusted_cells(self) -> Mapping[CellRef, bool]:
        rows = await self._matrix.all_cells()
        check = check_stored(StoredCell(*row) for row in rows)
        if not check.trusted():
            _log_untrusted(check)
            raise RoleMatrixStoredInvalidError(already_logged=True)
        return check.cells

    async def get_matrix(self) -> RoleMatrixData:
        """Return the whole stored matrix; only reads, never commits.

        Returns:
            The version, the five roles, the 24 keys and every stored applicable cell.

        Raises:
            PermissionDeniedError: The version row is missing (logged as one WARNING).
            RoleMatrixStoredInvalidError: The stored matrix cannot be trusted (logged as
                one WARNING with counts only); nothing is returned or written.
        """
        version = await self._matrix.get_version()
        if version is None:
            raise _version_missing()
        return _matrix_data(version, await self._trusted_cells())


def get_role_settings_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RoleSettingsService:
    """FastAPI dependency: a ``RoleSettingsService`` over the request's session."""
    return RoleSettingsService(db)
