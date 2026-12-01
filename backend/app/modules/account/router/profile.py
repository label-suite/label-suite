"""Routes of the signed-in caller's own profile settings (spec 01-04).

Every operation here authorizes with ``require_permission``: reads with
``account.profile.view``, writes with ``account.profile.edit``. The account comes only
from ``grant.principal``; no path, query or body carries an account identifier, so there
is no way to read or change another account. Handler docstrings become the published
operation descriptions, so they stay free of internal names.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, ErrorResponse
from app.modules.account.schemas import ProfileData, ProfileUpdateRequest
from app.modules.account.service import ProfileService, get_profile_service

__all__ = ["router"]

router = APIRouter()

_ERROR: dict[str, object] = {"model": ErrorResponse}
_VIEW = require_permission(PermissionKey.ACCOUNT_PROFILE_VIEW)
_EDIT = require_permission(PermissionKey.ACCOUNT_PROFILE_EDIT)


@router.get("/current-profile", responses={401: _ERROR, 403: _ERROR})
async def get_current_profile(
    request: Request,
    grant: Annotated[AccessGrant, Depends(_VIEW)],
    service: Annotated[ProfileService, Depends(get_profile_service)],
) -> ApiResponse[ProfileData]:
    """Return the caller's own profile; the Email is partly masked."""
    return ok(await service.get(grant.principal.user_id), request)


@router.patch("/current-profile", responses={401: _ERROR, 403: _ERROR})
async def update_current_profile(
    request: Request,
    body: ProfileUpdateRequest,
    grant: Annotated[AccessGrant, Depends(_EDIT)],
    service: Annotated[ProfileService, Depends(get_profile_service)],
) -> ApiResponse[ProfileData]:
    """Change the caller's own name and contact info."""
    data = await service.update(grant.principal.user_id, body.name, body.contact_info)
    return ok(data, request)
