"""Routes of the signed-in caller's own profile settings (spec 01-04).

Every operation here authorizes with ``require_permission``: reads with
``account.profile.view``, writes with ``account.profile.edit``. The account comes only
from ``grant.principal``; no path, query or body carries an account identifier, so there
is no way to read or change another account. Handler docstrings become the published
operation descriptions, so they stay free of internal names.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.core.authz import AccessGrant, require_permission
from app.core.clock import utc_now
from app.core.envelope import ok
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, ErrorResponse
from app.modules.account.schemas import (
    NotificationPreferencesData,
    NotificationPreferencesUpdateRequest,
    PasswordUpdateRequest,
    ProfileData,
    ProfileUpdateRequest,
)
from app.modules.account.service import (
    NotificationPreferenceService,
    PasswordChangeService,
    ProfileService,
    get_notification_preference_service,
    get_password_change_service,
    get_profile_service,
)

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


@router.put(
    "/current-password",
    status_code=204,
    responses={400: _ERROR, 401: _ERROR, 403: _ERROR, 409: _ERROR, 429: _ERROR},
)
async def update_current_password(
    body: PasswordUpdateRequest,
    grant: Annotated[AccessGrant, Depends(_EDIT)],
    service: Annotated[PasswordChangeService, Depends(get_password_change_service)],
) -> Response:
    """Change the caller's password, or set a first one; other devices must sign in again.

    This device stays signed in and no cookie changes. Answers 204 with no body.
    """
    await service.change(grant.principal, body.current_password, body.new_password, utc_now())
    return Response(status_code=204)


@router.get("/notification-preferences", responses={401: _ERROR, 403: _ERROR})
async def get_notification_preferences(
    request: Request,
    grant: Annotated[AccessGrant, Depends(_VIEW)],
    service: Annotated[NotificationPreferenceService, Depends(get_notification_preference_service)],
) -> ApiResponse[NotificationPreferencesData]:
    """Return the caller's switches for every configurable notification event."""
    return ok(await service.get(grant.principal.user_id), request)


@router.put("/notification-preferences", responses={401: _ERROR, 403: _ERROR})
async def update_notification_preferences(
    request: Request,
    body: NotificationPreferencesUpdateRequest,
    grant: Annotated[AccessGrant, Depends(_EDIT)],
    service: Annotated[NotificationPreferenceService, Depends(get_notification_preference_service)],
) -> ApiResponse[NotificationPreferencesData]:
    """Replace the caller's switches for every configurable notification event at once."""
    return ok(await service.replace(grant.principal.user_id, body.events), request)
