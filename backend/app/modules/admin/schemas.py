"""Request and response schemas of role settings (api-contract §共用的回應形狀).

Responses are explicit allowlists built by the service, never ORM rows. JSON uses the
camelCase aliases of ``ApiModel``.
"""

from typing import Annotated, Literal

from pydantic import Field, StrictBool, StrictInt, StringConstraints

from app.core.permissions import PermissionLayer, PermissionSection
from app.core.schemas import RequestModel, ResponseModel

__all__ = [
    "MAX_MATRIX_VERSION",
    "PermissionKeyData",
    "PermissionKeyText",
    "RoleKey",
    "RoleMatrixCellData",
    "RoleMatrixCellInput",
    "RoleMatrixData",
    "RoleMatrixRoleData",
    "RoleMatrixUpdateData",
    "RoleMatrixUpdateRequest",
]

RoleKey = Literal["user", "super_admin", "project_leader", "reviewer", "annotator"]
"""The five matrix columns: the two system roles, then the three task roles."""

MAX_MATRIX_VERSION = 2_147_483_647
"""The largest version a save may send; the column is a 32-bit integer."""

PermissionKeyText = Annotated[
    str,
    StringConstraints(
        min_length=1, max_length=64, pattern=r"^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$"
    ),
]
"""A permission key's shape only: dot-separated lower-case words, at most 64 characters.

Not an enum: a well-shaped key outside the whitelist reaches the service, which names it
as ``unknown_key`` instead of a schema error that hides which cell it was.
"""


class RoleMatrixCellInput(RequestModel):
    """One submitted cell; the role's layer is derived from the role, never sent."""

    role_key: RoleKey
    permission_key: PermissionKeyText
    allowed: StrictBool


class RoleMatrixUpdateRequest(RequestModel):
    """A whole-matrix save: the version that was read and the cells to keep."""

    version: Annotated[StrictInt, Field(ge=1, le=MAX_MATRIX_VERSION)]
    cells: Annotated[list[RoleMatrixCellInput], Field(min_length=1, max_length=200)]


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


class RoleMatrixUpdateData(ResponseModel):
    """The result of a save: whether anything changed, and the matrix after it."""

    changed: bool
    matrix: RoleMatrixData
