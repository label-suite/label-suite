"""The matrix provider of authorization step 3 (service layer).

``AdminPermissionMatrixProvider`` implements ``app.core.authz.PermissionMatrixProvider``
over the matrix tables; ``app.main`` puts it in ``app.state.permission_matrix_provider``
so ``app.core`` never imports this module (authz-steps-3-4 design D1, D3).

A missing version row, or a fixed cell that holds anything but its registered value, can
only come from a direct database edit; the authorizer refuses both, and this provider
writes one WARNING for each so the deployment can find it (role-settings clarification
Q9, Q10). The WARNING names the key and the role, never the stored value.
"""

import logging

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import MatrixLookup
from app.core.permissions import PERMISSION_REGISTRY, PermissionKey, PermissionLayer
from app.modules.admin.repository import AdminRolePermissionRepository

__all__ = ["AdminPermissionMatrixProvider"]

logger = logging.getLogger(__name__)


class AdminPermissionMatrixProvider:
    """Reads the role permission matrix for authorization step 3.

    Each lookup reads the version row and the requested cells afresh: nothing is
    cached, so a changed cell takes effect on the next decision (ADR-004 D6). Nothing
    is written and the session is never committed; the request owns it.
    """

    async def lookup(
        self,
        db: AsyncSession,
        layer: PermissionLayer,
        key: PermissionKey,
        role_keys: frozenset[str],
    ) -> MatrixLookup:
        """Return the matrix version and the given roles' existing cells for one key.

        Args:
            db: The request's session; only read.
            layer: The key's role layer.
            key: The permission key.
            role_keys: The effective roles of this decision.

        Returns:
            The version (``None`` when the version row is missing) and the cells that
            exist; a missing row is left out, so the authorizer refuses it. The result
            is the same whether or not a WARNING was written.
        """
        repository = AdminRolePermissionRepository(db)
        version = await repository.get_version()
        cells = await repository.cells_for(layer, str(key), role_keys)
        if version is None:
            logger.warning("roleMatrix=version_missing")
        fixed = PERMISSION_REGISTRY[key].fixed
        for role_key in sorted(cells):
            if role_key in fixed and cells[role_key] != fixed[role_key]:
                logger.warning("roleMatrix=fixed_cell_invalid key=%s role=%s", key.value, role_key)
        return MatrixLookup(version=version, cells=cells)
