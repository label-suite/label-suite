"""Routes of role settings (spec 06-02, ``api-contract.md``).

Every operation asks for both ``admin.role_settings.view`` and
``admin.role_settings.manage``: the two cells are fixed on for system administrators and
off for platform members, so asking for both widens nothing, and a broken cell of either
is refused at authorization step 3 before the stored matrix is checked (design D2). The
router only turns HTTP into service calls and wraps the result in the envelope. Handler
docstrings become the published operation descriptions, so they stay free of internal
names.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, ErrorResponse
from app.modules.admin.schemas import (
    RoleMatrixData,
    RoleMatrixUpdateData,
    RoleMatrixUpdateRequest,
)
from app.modules.admin.service import RoleSettingsService, get_role_settings_service

__all__ = ["REQUIRE_MANAGE", "REQUIRE_VIEW", "router"]

router = APIRouter()

_ERROR: dict[str, object] = {"model": ErrorResponse}
REQUIRE_VIEW = require_permission(PermissionKey.ADMIN_ROLE_SETTINGS_VIEW)
REQUIRE_MANAGE = require_permission(PermissionKey.ADMIN_ROLE_SETTINGS_MANAGE)

ViewGrant = Annotated[AccessGrant, Depends(REQUIRE_VIEW)]
RoleSettings = Annotated[RoleSettingsService, Depends(get_role_settings_service)]
_BOTH_CELLS = [Depends(REQUIRE_MANAGE)]


@router.get(
    "/role-matrix",
    dependencies=_BOTH_CELLS,
    responses={401: _ERROR, 403: _ERROR, 409: _ERROR},
)
async def get_role_matrix(
    request: Request, _grant: ViewGrant, service: RoleSettings
) -> ApiResponse[RoleMatrixData]:
    """Return the whole role permission matrix in display order.

    Cells that do not apply to a role's layer are not listed. A stored matrix that
    cannot be trusted is refused as a whole.
    """
    return ok(await service.get_matrix(), request)


@router.put(
    "/role-matrix",
    dependencies=_BOTH_CELLS,
    responses={code: _ERROR for code in (400, 401, 403, 409, 422)},
)
async def update_role_matrix(
    request: Request, body: RoleMatrixUpdateRequest, grant: ViewGrant, service: RoleSettings
) -> ApiResponse[RoleMatrixUpdateData]:
    """Save the whole role permission matrix against the version that was read.

    Only cells whose value differs from the stored one are written; a save that changes
    nothing keeps the version. Fixed cells, cells across layers and keys outside the
    whitelist are refused, each named in the errors.
    """
    return ok(await service.save_matrix(grant.principal, body), request)
