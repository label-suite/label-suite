"""Routes of user management (spec 06-01, ``api-contract.md``).

Reads authorize with ``admin.user_management.view`` and writes with
``admin.user_management.manage``; both cells are fixed on for system administrators and
off for platform members, so a platform member gets ``403`` before any data is read.
Query parameters are declared one by one, so an undeclared one is ignored (A2). The
router only turns HTTP into service calls and wraps the result in the envelope. Handler
docstrings become the published operation descriptions, so they stay free of internal
names.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, Response

from app.core.auth import SystemRole
from app.core.authz import AccessGrant, require_permission
from app.core.cookies import SessionCookies
from app.core.envelope import ok
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, ErrorResponse, PaginatedResponse
from app.modules.account.schemas import (
    AccountChangeData,
    AccountStatus,
    AccountStatusUpdateRequest,
    ManagedUserData,
    UpdatedUserData,
    UserListKeyword,
    UserUpdateRequest,
)
from app.modules.account.service import (
    UserAdminService,
    UserDirectoryService,
    get_user_admin_service,
    get_user_directory_service,
)

__all__ = ["router"]

router = APIRouter()

_ERROR: dict[str, object] = {"model": ErrorResponse}
REQUIRE_VIEW = require_permission(PermissionKey.ADMIN_USER_MANAGEMENT_VIEW)
REQUIRE_MANAGE = require_permission(PermissionKey.ADMIN_USER_MANAGEMENT_MANAGE)

UserId = Annotated[uuid.UUID, Path(alias="userId", description="The account ID.")]
Directory = Annotated[UserDirectoryService, Depends(get_user_directory_service)]
ViewGrant = Annotated[AccessGrant, Depends(REQUIRE_VIEW)]
ManageGrant = Annotated[AccessGrant, Depends(REQUIRE_MANAGE)]
Admin = Annotated[UserAdminService, Depends(get_user_admin_service)]
_WRITE_ERRORS: dict[int | str, dict[str, object]] = {
    code: _ERROR for code in (401, 403, 404, 409, 422)
}


def _signed_out(data: UpdatedUserData, response: Response) -> UpdatedUserData:
    """Clear this device's sign-in cookies when the service says it signed out."""
    if data.this_device_signed_out:
        SessionCookies.clear(response)
    return data


@router.get("/users", responses={401: _ERROR, 403: _ERROR, 422: _ERROR})
async def list_users(
    request: Request,
    _grant: ViewGrant,
    service: Directory,
    q: Annotated[
        UserListKeyword | None, Query(description="Part of the name or the Email.")
    ] = None,
    role: Annotated[SystemRole | None, Query(description="Keep one system role.")] = None,
    status: Annotated[AccountStatus | None, Query(description="Keep one status.")] = None,
    limit: Annotated[int, Query(ge=1, le=100, description="Page size.")] = 20,
    offset: Annotated[int, Query(ge=0, description="Matches to skip.")] = 0,
) -> ApiResponse[PaginatedResponse[ManagedUserData]]:
    """List every account of the platform, newest first.

    The keyword matches part of the name or the Email, ignoring case; percent signs,
    underscores and backslashes are plain characters.
    """
    page = await service.list_users(keyword=q, role=role, status=status, limit=limit, offset=offset)
    return ok(page, request)


@router.get("/users/{userId}", responses={401: _ERROR, 403: _ERROR, 404: _ERROR, 422: _ERROR})
async def get_user(
    request: Request, user_id: UserId, _grant: ViewGrant, service: Directory
) -> ApiResponse[ManagedUserData]:
    """Return one account."""
    return ok(await service.get_user(user_id), request)


@router.get(
    "/users/{userId}/account-changes",
    responses={401: _ERROR, 403: _ERROR, 404: _ERROR, 422: _ERROR},
)
async def list_account_changes(
    request: Request,
    user_id: UserId,
    _grant: ViewGrant,
    service: Directory,
    limit: Annotated[int, Query(ge=1, le=100, description="Page size.")] = 20,
    offset: Annotated[int, Query(ge=0, description="Records to skip.")] = 0,
) -> ApiResponse[PaginatedResponse[AccountChangeData]]:
    """List the recorded changes of one account, newest first."""
    return ok(await service.list_changes(user_id, limit, offset), request)


@router.put("/users/{userId}", responses=_WRITE_ERRORS)
async def update_user(
    request: Request,
    response: Response,
    user_id: UserId,
    body: UserUpdateRequest,
    grant: ManageGrant,
    service: Admin,
) -> ApiResponse[UpdatedUserData]:
    """Save an account's name, Email and system role.

    Changing the Email signs the account out everywhere; changing your own Email also
    clears this device's sign-in cookies. The Seeder admin and the last active system
    administrator cannot be demoted.
    """
    data = await service.update(grant.principal, user_id, body.name, body.email, body.role)
    return ok(_signed_out(data, response), request)


@router.put("/users/{userId}/account-status", responses=_WRITE_ERRORS)
async def update_account_status(
    request: Request,
    response: Response,
    user_id: UserId,
    body: AccountStatusUpdateRequest,
    grant: ManageGrant,
    service: Admin,
) -> ApiResponse[UpdatedUserData]:
    """Deactivate or activate an account.

    Deactivating signs the account out everywhere; deactivating yourself also clears this
    device's sign-in cookies. The Seeder admin and the last active system administrator
    cannot be deactivated.
    """
    data = await service.set_status(grant.principal, user_id, active=body.status == "active")
    return ok(_signed_out(data, response), request)
