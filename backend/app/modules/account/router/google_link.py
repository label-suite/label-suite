"""Routes of linking a Google account and changing the linked one (spec 01-04).

Both steps of a first link and both steps of a change need both ``account.profile.view``
and ``account.profile.edit`` (``require_permission``) and act only on ``grant.principal``. They
share the flow cookie, ``GoogleAuthorizationData`` and the rule that a refused finish
clears only the flow cookie, so they live together, apart from the rest of the profile
settings (B11). Handler docstrings become the published operation descriptions, so they
stay free of internal names.
"""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response

from app.core.authz import AccessGrant
from app.core.clock import utc_now
from app.core.cookies import SessionCookies
from app.core.envelope import ok
from app.core.schemas import ApiResponse, ErrorResponse
from app.modules.account.router.profile import REQUIRE_EDIT, REQUIRE_VIEW
from app.modules.account.schemas import (
    GoogleAuthorizationData,
    GoogleLinkAuthorizationRequest,
    GoogleLinkChangeAuthorizationRequest,
    GoogleLinkChangeRequest,
    GoogleLinkRequest,
)
from app.modules.account.service import (
    AccountUpdateConflictError,
    GoogleAccountChangeService,
    GoogleAccountUnchangedError,
    GoogleChangeFailedError,
    GoogleLinkFailedError,
    GoogleLinkService,
    get_google_account_change_service,
    get_google_link_service,
)

__all__ = ["router"]

router = APIRouter()

_ERROR: dict[str, object] = {"model": ErrorResponse}


@router.post(
    "/google-link-authorizations",
    dependencies=[Depends(REQUIRE_VIEW)],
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
    "/google-links",
    dependencies=[Depends(REQUIRE_VIEW)],
    status_code=204,
    responses={400: _ERROR, 401: _ERROR, 403: _ERROR, 409: _ERROR},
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
    "/google-link-change-authorizations",
    dependencies=[Depends(REQUIRE_VIEW)],
    responses={400: _ERROR, 401: _ERROR, 403: _ERROR, 409: _ERROR, 429: _ERROR},
)
async def create_google_link_change_authorization(
    request: Request,
    response: Response,
    body: GoogleLinkChangeAuthorizationRequest,
    grant: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
    service: Annotated[GoogleAccountChangeService, Depends(get_google_account_change_service)],
) -> ApiResponse[GoogleAuthorizationData]:
    """Start changing the Google account linked to the caller's account.

    Asks for the current password; only an account that is linked and has a local
    password can change. Returns Google's authorisation URL for a full-page navigation;
    the flow state stays in a cookie.
    """
    started = await service.begin(grant.principal, body.current_password)
    SessionCookies.set_oidc_flow(response, started.flow_cookie)
    return ok(GoogleAuthorizationData(authorization_url=started.url), request)


@router.post(
    "/google-link-changes",
    dependencies=[Depends(REQUIRE_VIEW)],
    status_code=204,
    responses={400: _ERROR, 401: _ERROR, 403: _ERROR, 409: _ERROR},
)
async def create_google_link_change(
    request: Request,
    background: BackgroundTasks,
    body: GoogleLinkChangeRequest,
    grant: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
    service: Annotated[GoogleAccountChangeService, Depends(get_google_account_change_service)],
) -> Response:
    """Finish changing the linked Google account with what Google returned.

    Every device signs out and the local password is kept. Answers 204 with no body and
    clears this device's sign-in cookies.
    """
    try:
        notice = await service.complete(
            grant.principal,
            body.code,
            body.state,
            SessionCookies.read_oidc_flow(request),
            utc_now(),
        )
    except (
        GoogleChangeFailedError,
        GoogleAccountUnchangedError,
        AccountUpdateConflictError,
    ) as exc:
        exc.response_hook = SessionCookies.clear_oidc_flow
        raise
    background.add_task(service.notify, notice)
    response = Response(status_code=204)
    SessionCookies.clear(response)
    SessionCookies.clear_oidc_flow(response)
    return response
