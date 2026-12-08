"""Request and response schemas of role settings (api-contract §共用的回應形狀).

Responses are explicit allowlists built by the service, never ORM rows. JSON uses the
camelCase aliases of ``ApiModel``.
"""

from typing import Literal

from app.core.permissions import PermissionLayer, PermissionSection
from app.core.schemas import ResponseModel

__all__ = [
    "PermissionKeyData",
    "RoleKey",
    "RoleMatrixCellData",
    "RoleMatrixData",
    "RoleMatrixRoleData",
]

RoleKey = Literal["user", "super_admin", "project_leader", "reviewer", "annotator"]
"""The five matrix columns: the two system roles, then the three task roles."""


class RoleMatrixRoleData(ResponseModel):
    """One matrix column: a role and its layer."""

    key: RoleKey
    layer: PermissionLayer


class PermissionKeyData(ResponseModel):
    """One whitelisted permission key and where it is shown."""

    key: str
    layer: PermissionLayer
    section: PermissionSection
    enabled: bool


class RoleMatrixCellData(ResponseModel):
    """One applicable cell; ``fixed`` cells can never be changed."""

    role_key: RoleKey
    permission_key: str
    allowed: bool
    fixed: bool


class RoleMatrixData(ResponseModel):
    """The whole stored matrix in display order; cross-layer cells are never listed."""

    version: int
    roles: list[RoleMatrixRoleData]
    keys: list[PermissionKeyData]
    cells: list[RoleMatrixCellData]
