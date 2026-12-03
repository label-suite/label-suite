"""Routes of the signed-in caller's own profile settings (spec 01-04).

Every operation here authorizes with ``require_permission``: reads with
``account.profile.view``, writes with ``account.profile.edit``. The account comes only
from ``grant.principal``; no path, query or body carries an account identifier, so there
is no way to read or change another account. Handler docstrings become the published
operation descriptions, so they stay free of internal names.
"""

from collections.abc import Iterator
from typing import Annotated, BinaryIO
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from pydantic import WithJsonSchema
from starlette.responses import StreamingResponse
from starlette.types import Receive, Scope, Send

from app.core.authz import AccessGrant, PermissionDeniedError, require_permission
from app.core.clock import utc_now
from app.core.cookies import SessionCookies
from app.core.envelope import ok
from app.core.paths import API_V1_PREFIX
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, ErrorResponse
from app.core.upload_storage import UploadValidationError
from app.modules.account.router.avatar_form import avatar_form, invalid_form, multipart_schema
from app.modules.account.schemas import (
    EmailChangeRequest,
    EmailChangeResendRequest,
    GoogleAuthorizationData,
    GoogleLinkAuthorizationRequest,
    GoogleLinkRequest,
    NotificationPreferencesData,
    NotificationPreferencesUpdateRequest,
    PasswordUpdateRequest,
    PendingEmailChangeData,
    ProfileData,
    ProfileUpdateRequest,
)
from app.modules.account.service import (
    AccountUpdateConflictError,
    EmailChangeService,
    GoogleLinkFailedError,
    GoogleLinkService,
    NotificationPreferenceService,
    PasswordChangeService,
    ProfileService,
    get_email_change_service,
    get_google_link_service,
    get_notification_preference_service,
    get_password_change_service,
    get_profile_service,
    require_email_change,
)

__all__ = ["EXPECTED_ACCOUNT_HEADER", "REQUIRE_EDIT", "REQUIRE_VIEW", "router"]

router = APIRouter()

_ERROR: dict[str, object] = {"model": ErrorResponse}
REQUIRE_VIEW = require_permission(PermissionKey.ACCOUNT_PROFILE_VIEW)
REQUIRE_EDIT = require_permission(PermissionKey.ACCOUNT_PROFILE_EDIT)
EXPECTED_ACCOUNT_HEADER = "X-Expected-Account-Id"
ExpectedAccountId = Annotated[
    UUID | None,
    WithJsonSchema({"type": "string", "format": "uuid"}),
    Header(alias=EXPECTED_ACCOUNT_HEADER, description="Account that opened the profile form."),
]
CURRENT_PROFILE_LOCATION = f"{API_V1_PREFIX}/current-profile"
"""Where a pending Email change is read back; the ``Location`` of the two ``201``."""
_CREATED_PENDING: dict[str, object] = {
    "headers": {
        "Location": {
            "description": "The profile that shows the pending Email change.",
            "schema": {"type": "string"},
        }
    },
}
_EMAIL_CHANGE_RESPONSES: dict[int | str, dict[str, object]] = {
    201: _CREATED_PENDING,
    401: _ERROR,
    403: _ERROR,
    409: _ERROR,
    429: _ERROR,
    503: _ERROR,
}
"""What both Email-change writes declare; submitting adds ``400``, resending ``404``."""


def _profile_owner(grant: AccessGrant, expected_account_id: UUID | None) -> UUID:
    """Return the authorized account after checking the form's optional precondition."""
    owner = grant.principal.user_id
    if expected_account_id is not None and expected_account_id != owner:
        raise PermissionDeniedError
    return owner


class _AvatarResponse(StreamingResponse):
    def __init__(self, stream: BinaryIO, media_type: str) -> None:
        self._stream = stream

        def chunks() -> Iterator[bytes]:
            while chunk := stream.read(64 * 1024):
                yield chunk

        super().__init__(
            chunks(),
            media_type=media_type,
            headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            self._stream.close()


@router.get(
    "/current-profile-avatar",
    response_class=StreamingResponse,
    responses={
        200: {
            "content": {
                mime: {"schema": {"type": "string", "format": "binary"}}
                for mime in ("image/jpeg", "image/png", "image/webp")
            },
            "headers": {
                key: {"schema": {"type": "string"}}
                for key in ("Cache-Control", "X-Content-Type-Options")
            },
        },
        401: _ERROR,
        403: _ERROR,
        404: _ERROR,
        422: _ERROR,
        500: _ERROR,
    },
)
async def get_current_profile_avatar(
    grant: Annotated[AccessGrant, Depends(REQUIRE_VIEW)],
    service: Annotated[ProfileService, Depends(get_profile_service)],
    v: Annotated[str, Query(min_length=64, max_length=64, pattern="^[0-9a-f]{64}$")],
) -> StreamingResponse:
    """Read the original bytes of the caller's current avatar version."""
    stream, media_type = await service.open_avatar(grant.principal.user_id, v)
    return _AvatarResponse(stream, media_type)


@router.put(
    "/current-profile-avatar",
    openapi_extra=multipart_schema(),
    responses={401: _ERROR, 403: _ERROR, 409: _ERROR, 413: _ERROR, 422: _ERROR, 500: _ERROR},
)
async def update_current_profile_avatar(
    request: Request,
    grant: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
    service: Annotated[ProfileService, Depends(get_profile_service)],
    expected_account_id: ExpectedAccountId = None,
) -> ApiResponse[ProfileData]:
    """Save the caller's text fields and replace or remove the avatar in one operation."""
    owner = _profile_owner(grant, expected_account_id)
    async with avatar_form(request) as (fields, upload):
        try:
            data = await service.update_avatar(owner, fields, upload, utc_now())
        except UploadValidationError:
            raise invalid_form("avatar") from None
    return ok(data, request)


@router.get(
    "/current-profile",
    responses={
        200: {
            "headers": {
                "Cache-Control": {
                    "description": "Personal profile data must not be stored by HTTP caches.",
                    "schema": {"type": "string"},
                },
            },
        },
        401: _ERROR,
        403: _ERROR,
    },
)
async def get_current_profile(
    request: Request,
    response: Response,
    grant: Annotated[AccessGrant, Depends(REQUIRE_VIEW)],
    service: Annotated[ProfileService, Depends(get_profile_service)],
    expected_account_id: ExpectedAccountId = None,
) -> ApiResponse[ProfileData]:
    """Return the caller's own profile; the Email is partly masked."""
    owner = _profile_owner(grant, expected_account_id)
    data = await service.get(owner, utc_now())
    response.headers["Cache-Control"] = "private, no-store"
    return ok(data, request)


@router.patch("/current-profile", responses={401: _ERROR, 403: _ERROR, 409: _ERROR})
async def update_current_profile(
    request: Request,
    body: ProfileUpdateRequest,
    grant: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
    service: Annotated[ProfileService, Depends(get_profile_service)],
    expected_account_id: ExpectedAccountId = None,
) -> ApiResponse[ProfileData]:
    """Change the caller's own name and contact info."""
    owner = _profile_owner(grant, expected_account_id)
    data = await service.update(owner, body.name, body.contact_info, utc_now())
    return ok(data, request)


@router.put(
    "/current-password",
    status_code=204,
    responses={400: _ERROR, 401: _ERROR, 403: _ERROR, 409: _ERROR, 429: _ERROR},
)
async def update_current_password(
    body: PasswordUpdateRequest,
    grant: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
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
    grant: Annotated[AccessGrant, Depends(REQUIRE_VIEW)],
    service: Annotated[NotificationPreferenceService, Depends(get_notification_preference_service)],
) -> ApiResponse[NotificationPreferencesData]:
    """Return the caller's switches for every configurable notification event."""
    return ok(await service.get(grant.principal.user_id), request)


@router.put("/notification-preferences", responses={401: _ERROR, 403: _ERROR})
async def update_notification_preferences(
    request: Request,
    body: NotificationPreferencesUpdateRequest,
    grant: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
    service: Annotated[NotificationPreferenceService, Depends(get_notification_preference_service)],
) -> ApiResponse[NotificationPreferencesData]:
    """Replace the caller's switches for every configurable notification event at once."""
    return ok(await service.replace(grant.principal.user_id, body.events), request)


@router.post(
    "/google-link-authorizations",
    responses={400: _ERROR, 401: _ERROR, 403: _ERROR, 409: _ERROR, 429: _ERROR},
)
async def create_google_link_authorization(
    request: Request,
    response: Response,
    body: GoogleLinkAuthorizationRequest,
    grant: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
    service: Annotated[GoogleLinkService, Depends(get_google_link_service)],
) -> ApiResponse[GoogleAuthorizationData]:
    """Start linking a Google account to the caller's account.

    Asks for the current password when the account has one. Returns Google's
    authorisation URL for a full-page navigation; the flow state stays in a cookie.
    """
    started = await service.begin(grant.principal, body.current_password)
    SessionCookies.set_oidc_flow(response, started.flow_cookie)
    return ok(GoogleAuthorizationData(authorization_url=started.url), request)


@router.post(
    "/google-links", status_code=204, responses={400: _ERROR, 401: _ERROR, 403: _ERROR, 409: _ERROR}
)
async def create_google_link(
    request: Request,
    body: GoogleLinkRequest,
    grant: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
    service: Annotated[GoogleLinkService, Depends(get_google_link_service)],
) -> Response:
    """Finish linking with the code and state Google returned; every device signs out.

    Answers 204 with no body and clears this device's sign-in cookies.
    """
    try:
        await service.complete(
            grant.principal,
            body.code,
            body.state,
            SessionCookies.read_oidc_flow(request),
            utc_now(),
        )
    except (GoogleLinkFailedError, AccountUpdateConflictError) as exc:
        exc.response_hook = SessionCookies.clear_oidc_flow
        raise
    response = Response(status_code=204)
    SessionCookies.clear(response)
    SessionCookies.clear_oidc_flow(response)
    return response


@router.post(
    "/email-changes",
    status_code=201,
    dependencies=[Depends(REQUIRE_EDIT), Depends(require_email_change)],
    responses={**_EMAIL_CHANGE_RESPONSES, 400: _ERROR},
)
async def create_email_change(
    request: Request,
    response: Response,
    body: EmailChangeRequest,
    grant: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
    service: Annotated[EmailChangeService, Depends(get_email_change_service)],
) -> ApiResponse[PendingEmailChangeData]:
    """Ask to change the caller's Email and mail a verification link to the new one.

    Asks for the current password when the account has one. The Email changes only when
    the link is used; until then the caller signs in with the current one.
    """
    data = await service.submit(grant.principal, body.new_email, body.current_password, utc_now())
    response.headers["Location"] = CURRENT_PROFILE_LOCATION
    return ok(data, request)


@router.post(
    "/email-change-resends",
    status_code=201,
    dependencies=[Depends(REQUIRE_EDIT), Depends(require_email_change)],
    responses={**_EMAIL_CHANGE_RESPONSES, 404: _ERROR},
)
async def create_email_change_resend(
    request: Request,
    response: Response,
    body: EmailChangeResendRequest,
    grant: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
    service: Annotated[EmailChangeService, Depends(get_email_change_service)],
) -> ApiResponse[PendingEmailChangeData]:
    """Mail a new verification link for the caller's pending Email change.

    The previous link stops working and the new one lasts from this mail. Allowed once a
    minute.
    """
    data = await service.resend(grant.principal, utc_now())
    response.headers["Location"] = CURRENT_PROFILE_LOCATION
    return ok(data, request)
