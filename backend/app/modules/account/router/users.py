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
from app.core.paths import API_V1_PREFIX
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, ErrorResponse, PaginatedResponse
from app.modules.account.schemas import (
    DEFAULT_USER_LIST_SORT,
    AccountChangeData,
    AccountStatus,
    AccountStatusUpdateRequest,
    CreatedUserData,
    ManagedUserData,
    PasswordSetupMailData,
    PasswordSetupMailRequest,
    UpdatedUserData,
    UserCreateRequest,
    UserListKeyword,
    UserListSort,
    UserUpdateRequest,
)
from app.modules.account.service import (
    UserAdminService,
    UserDeletionService,
    UserDirectoryService,
    UserInvitationService,
    get_user_admin_service,
    get_user_deletion_service,
    get_user_directory_service,
    get_user_invitation_service,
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
Invitations = Annotated[UserInvitationService, Depends(get_user_invitation_service)]
Deletions = Annotated[UserDeletionService, Depends(get_user_deletion_service)]
_CREATED: dict[str, object] = {
    "headers": {
        "Location": {"description": "The account's address.", "schema": {"type": "string"}},
    },
}
_INVITE_ERRORS: dict[int | str, dict[str, object]] = {
    201: _CREATED,
    **{code: _ERROR for code in (401, 403, 404, 409, 422, 503)},
}


def _location(user_id: object) -> str:
    return f"{API_V1_PREFIX}/users/{user_id}"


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
    sort: Annotated[
        UserListSort, Query(description="The column to order by and its direction.")
    ] = DEFAULT_USER_LIST_SORT,
    limit: Annotated[int, Query(ge=1, le=100, description="Page size.")] = 20,
    offset: Annotated[int, Query(ge=0, description="Matches to skip.")] = 0,
) -> ApiResponse[PaginatedResponse[ManagedUserData]]:
    """List the accounts of the platform, newest first unless another order is asked for.

    The keyword matches part of the name or the Email, ignoring case; percent signs,
    underscores and backslashes are plain characters. Deleted accounts are listed only when
    their status is asked for; they have no name and no Email, so they come last in both
    directions of these two columns.
    """
    page = await service.list_users(
        keyword=q, role=role, status=status, sort=sort, limit=limit, offset=offset
    )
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


@router.post("/users", status_code=201, responses=_INVITE_ERRORS)
async def create_user(
    request: Request,
    response: Response,
    body: UserCreateRequest,
    grant: ManageGrant,
    service: Invitations,
) -> ApiResponse[CreatedUserData]:
    """Create an active account and send its set-password mail.

    The mail is sent before anything is saved: when it cannot go out, no account is
    created. Without a mail service the account is created and the link goes to the
    server's log. The link is never in the response. May take up to about 10 seconds.
    """
    data = await service.create(grant.principal, body.name, body.email, body.role)
    response.headers["Location"] = _location(data.user.id)
    return ok(data, request)


@router.post("/users/{userId}/password-setup-mails", status_code=201, responses=_INVITE_ERRORS)
async def create_password_setup_mail(
    request: Request,
    response: Response,
    user_id: UserId,
    body: PasswordSetupMailRequest,
    grant: ManageGrant,
    service: Invitations,
) -> ApiResponse[PasswordSetupMailData]:
    """Send a new set-password link to an active account that has no password yet.

    The previous link stops working once the new one is saved; when the mail cannot go
    out, nothing changes. The link is never in the response.
    """
    data = await service.resend(grant.principal, user_id)
    response.headers["Location"] = _location(user_id)
    return ok(data, request)


@router.delete(
    "/users/{userId}",
    status_code=204,
    response_class=Response,
    responses=_WRITE_ERRORS,
)
async def delete_user(user_id: UserId, grant: ManageGrant, service: Deletions) -> Response:
    """Delete a deactivated account.

    The name, Email and every other personal detail are erased in place and the account
    can no longer sign in; it is then shown only by a short code. Deleting an account
    that is already deleted succeeds and changes nothing. An active account and the
    Seeder admin cannot be deleted.
    """
    await service.delete(grant.principal, user_id)
    return Response(status_code=204)
