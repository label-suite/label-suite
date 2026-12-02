"""Sign-in, session, registration and password-link routes (``api-contract.md``).

The router turns HTTP into service calls: it builds ``SourceInfo``, sets and clears the
login cookies through ``SessionCookies`` (the only place that writes cookies), adds
``Location`` to the ``201`` responses and wraps data in the envelope. The registration
submit answers ``202`` with neither ``Location`` nor a cookie, and never reads who is
signed in; the registration link answers ``201`` with a new session, handing this
device's refresh cookie to the service so the session it replaces ends. The password-reset
request answers ``202`` with an empty ``data`` on every path and always hands the
service's ``deliver`` to ``BackgroundTasks``, so the mail is queued only after the response
has been sent. The password-link check and redemption answer ``200`` with only the link's
purpose and neither set nor clear a cookie, even though the redemption signs the account
out everywhere. Handler docstrings become the published operation descriptions, so they
stay free of internal names.
"""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response

from app.core.auth import AuthenticationRequiredError, Principal, get_current_principal
from app.core.clock import utc_now
from app.core.cookies import SessionCookies
from app.core.envelope import ok
from app.core.paths import API_V1_PREFIX
from app.core.schemas import ApiResponse, ErrorResponse
from app.modules.account.schemas import (
    EmailChangeVerificationRequest,
    GoogleAuthorizationData,
    GoogleSessionRequest,
    LoginOptionsData,
    LoginRequest,
    PasswordLinkCheckData,
    PasswordLinkCheckRequest,
    PasswordLinkRedemptionData,
    PasswordLinkRedemptionRequest,
    PasswordResetAcceptedData,
    PasswordResetRequest,
    RefreshRequest,
    RegistrationAcceptedData,
    RegistrationRequest,
    RegistrationVerificationRequest,
    SessionData,
)
from app.modules.account.service import (
    EmailChangeVerificationService,
    GoogleFlowInvalidError,
    GoogleLoginRejectedError,
    GoogleLoginService,
    GoogleUnavailableError,
    IssuedSession,
    LoginOptionsService,
    PasswordLinkService,
    PasswordLoginService,
    PasswordResetService,
    RegistrationService,
    SessionExpiredError,
    SessionInvalidError,
    SessionService,
    SourceInfo,
    get_email_change_verification_service,
    get_google_login_service,
    get_login_options_service,
    get_password_link_service,
    get_password_login_service,
    get_password_reset_service,
    get_registration_service,
    get_session_service,
    require_self_registration,
    session_data,
)

__all__ = ["router"]

router = APIRouter()

CURRENT_SESSION_LOCATION = f"{API_V1_PREFIX}/current-session"
_ERROR: dict[str, object] = {"model": ErrorResponse}


def _source(request: Request) -> SourceInfo:
    address = request.client.host if request.client is not None else ""
    return SourceInfo(address=address, user_agent=request.headers.get("user-agent", ""))


def _deliver(response: Response, issued: IssuedSession, now: datetime) -> None:
    SessionCookies.set_session(
        response,
        access_value=issued.access_token,
        refresh_value=issued.refresh_token,
        csrf_value=issued.csrf_token,
        expires_at=issued.expires_at,
        now=now,
    )
    response.headers["Location"] = CURRENT_SESSION_LOCATION


@router.get("/auth-options")
async def get_auth_options(
    request: Request,
    service: Annotated[LoginOptionsService, Depends(get_login_options_service)],
) -> ApiResponse[LoginOptionsData]:
    """Return which sign-in options this deployment offers. Needs no credentials."""
    return ok(service.get(), request)


@router.post("/sessions", status_code=201, responses={401: _ERROR, 429: _ERROR})
async def create_session(
    request: Request,
    response: Response,
    body: LoginRequest,
    service: Annotated[PasswordLoginService, Depends(get_password_login_service)],
) -> ApiResponse[SessionData]:
    """Sign in with Email and password and start a session on this device."""
    now = utc_now()
    issued = await service.login(body.email, body.password, _source(request), now)
    _deliver(response, issued, now)
    return ok(session_data(issued.user), request)


@router.get("/current-session", responses={401: _ERROR})
async def get_current_session(
    request: Request,
    principal: Annotated[Principal, Depends(get_current_principal)],
    service: Annotated[SessionService, Depends(get_session_service)],
) -> ApiResponse[SessionData]:
    """Return the signed-in caller."""
    return ok(await service.current(principal), request)


@router.post("/session-refreshes", status_code=201, responses={401: _ERROR, 409: _ERROR})
async def create_session_refresh(
    request: Request,
    response: Response,
    body: RefreshRequest,
    service: Annotated[SessionService, Depends(get_session_service)],
) -> ApiResponse[SessionData]:
    """Extend the session of this device and rotate its credentials. The body is ``{}``."""
    raw = SessionCookies.read_refresh(request)
    if raw is None:
        raise AuthenticationRequiredError
    now = utc_now()
    try:
        issued = await service.refresh(raw, now)
    except (SessionExpiredError, SessionInvalidError) as exc:
        exc.response_hook = SessionCookies.clear
        raise
    _deliver(response, issued, now)
    return ok(session_data(issued.user), request)


@router.delete("/current-session", status_code=204)
async def delete_current_session(
    request: Request,
    service: Annotated[SessionService, Depends(get_session_service)],
) -> Response:
    """Sign this device out. Always answers 204 and clears the session cookies."""
    await service.logout(SessionCookies.read_refresh(request), utc_now())
    response = Response(status_code=204)
    SessionCookies.clear(response)
    return response


@router.get("/google-authorization", responses={409: _ERROR})
async def get_google_authorization(
    request: Request,
    response: Response,
    service: Annotated[GoogleLoginService, Depends(get_google_login_service)],
) -> ApiResponse[GoogleAuthorizationData]:
    """Start Google sign-in: return Google's authorisation URL for a full-page navigation."""
    started = await service.begin()
    SessionCookies.set_oidc_flow(response, started.flow_cookie)
    return ok(GoogleAuthorizationData(authorization_url=started.url), request)


@router.post("/google-sessions", status_code=201, responses={400: _ERROR, 401: _ERROR, 409: _ERROR})
async def create_google_session(
    request: Request,
    response: Response,
    body: GoogleSessionRequest,
    service: Annotated[GoogleLoginService, Depends(get_google_login_service)],
) -> ApiResponse[SessionData]:
    """Finish Google sign-in with the code and state Google returned, and start a session."""
    now = utc_now()
    try:
        issued = await service.complete(
            body.code, body.state, SessionCookies.read_oidc_flow(request), _source(request), now
        )
    except (GoogleFlowInvalidError, GoogleLoginRejectedError, GoogleUnavailableError) as exc:
        exc.response_hook = SessionCookies.clear_oidc_flow
        raise
    _deliver(response, issued, now)
    SessionCookies.clear_oidc_flow(response)
    return ok(session_data(issued.user), request)


@router.post(
    "/registrations",
    status_code=202,
    dependencies=[Depends(require_self_registration)],
    responses={409: _ERROR, 503: _ERROR},
)
async def create_registration(
    request: Request,
    body: RegistrationRequest,
    service: Annotated[RegistrationService, Depends(get_registration_service)],
) -> ApiResponse[RegistrationAcceptedData]:
    """Submit a self-registration and mail its link; the answer never reveals an account."""
    data = await service.submit(body.name, body.email, body.password, utc_now())
    return ok(data, request)


@router.post("/registration-verifications", status_code=201, responses={400: _ERROR})
async def create_registration_verification(
    request: Request,
    response: Response,
    body: RegistrationVerificationRequest,
    service: Annotated[RegistrationService, Depends(get_registration_service)],
) -> ApiResponse[SessionData]:
    """Complete a self-registration with the link from the mail and start a session."""
    now = utc_now()
    issued = await service.verify(
        body.token, _source(request), now, SessionCookies.read_refresh(request)
    )
    _deliver(response, issued, now)
    return ok(session_data(issued.user), request)


@router.post("/password-reset-requests", status_code=202)
async def create_password_reset_request(
    request: Request,
    background: BackgroundTasks,
    body: PasswordResetRequest,
    service: Annotated[PasswordResetService, Depends(get_password_reset_service)],
) -> ApiResponse[PasswordResetAcceptedData]:
    """Request a password reset link by mail; the answer never reveals an account."""
    outcome = await service.request(body.email, utc_now())
    background.add_task(service.deliver, outcome.pending)
    return ok(outcome.data, request)


@router.post("/password-link-checks", responses={400: _ERROR})
async def create_password_link_check(
    request: Request,
    body: PasswordLinkCheckRequest,
    service: Annotated[PasswordLinkService, Depends(get_password_link_service)],
) -> ApiResponse[PasswordLinkCheckData]:
    """Check whether a password link from a mail can be used, without using it."""
    return ok(await service.check(body.token, utc_now()), request)


@router.post("/password-link-redemptions", responses={400: _ERROR})
async def create_password_link_redemption(
    request: Request,
    body: PasswordLinkRedemptionRequest,
    service: Annotated[PasswordLinkService, Depends(get_password_link_service)],
) -> ApiResponse[PasswordLinkRedemptionData]:
    """Set a new password with a password link from a mail; every device must sign in again."""
    return ok(await service.redeem(body.token, body.password, utc_now()), request)


@router.post("/email-change-verifications", status_code=204, responses={400: _ERROR, 409: _ERROR})
async def create_email_change_verification(
    request: Request,
    body: EmailChangeVerificationRequest,
    service: Annotated[
        EmailChangeVerificationService, Depends(get_email_change_verification_service)
    ],
) -> Response:
    """Change the Email with the link from the verification mail; every device signs out.

    Needs no sign-in. Answers 204 with no body; this device's sign-in cookies are cleared
    only when it was signed in as the account whose Email changed.
    """
    verified = await service.verify(body.token, SessionCookies.read_refresh(request), utc_now())
    response = Response(status_code=204)
    if verified.this_device_signed_out:
        SessionCookies.clear(response)
    return response
