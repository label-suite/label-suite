"""The production assembly hands every account service the real ``SessionService``.

Spec ``account-write-gate`` "正式組裝仍交出真的登入狀態 service": the services declare their
session collaborator as the ``SessionRevocation`` or ``GoogleSignInSessions`` protocol, so
the type checker accepts any structurally matching object; this test proves the FastAPI
dependency factories still build each of the seven services with ``SessionService`` itself.
The factories run through a real request on the production app (Google configured).
"""

from typing import Annotated, Any

import httpx
import pytest
from fastapi import Depends, FastAPI

from app.modules.account.service import SessionService
from app.modules.account.service.email_change_verification import (
    EmailChangeVerificationService,
    get_email_change_verification_service,
)
from app.modules.account.service.google import GoogleLoginService, get_google_login_service
from app.modules.account.service.google_change import (
    GoogleAccountChangeService,
    get_google_account_change_service,
)
from app.modules.account.service.google_link import GoogleLinkService, get_google_link_service
from app.modules.account.service.password_change import (
    PasswordChangeService,
    get_password_change_service,
)
from app.modules.account.service.password_link import (
    PasswordLinkService,
    get_password_link_service,
)
from app.modules.account.service.user_admin import UserAdminService, get_user_admin_service

pytestmark = pytest.mark.integration

PROBE_PATH = "/test-session-collaborators"


async def test_every_service_gets_the_real_session_service(
    google_app: FastAPI, google_client: httpx.AsyncClient
) -> None:
    built: list[Any] = []

    async def probe(
        email_change: Annotated[
            EmailChangeVerificationService, Depends(get_email_change_verification_service)
        ],
        google_change: Annotated[
            GoogleAccountChangeService, Depends(get_google_account_change_service)
        ],
        google_link: Annotated[GoogleLinkService, Depends(get_google_link_service)],
        password_link: Annotated[PasswordLinkService, Depends(get_password_link_service)],
        password_change: Annotated[PasswordChangeService, Depends(get_password_change_service)],
        user_admin: Annotated[UserAdminService, Depends(get_user_admin_service)],
        google_login: Annotated[GoogleLoginService, Depends(get_google_login_service)],
    ) -> None:
        built.extend(
            [
                email_change,
                google_change,
                google_link,
                password_link,
                password_change,
                user_admin,
                google_login,
            ]
        )

    google_app.add_api_route(PROBE_PATH, probe, methods=["GET"])

    response = await google_client.get(PROBE_PATH)

    assert response.status_code == 200
    assert [type(service).__name__ for service in built] == [
        "EmailChangeVerificationService",
        "GoogleAccountChangeService",
        "GoogleLinkService",
        "PasswordLinkService",
        "PasswordChangeService",
        "UserAdminService",
        "GoogleLoginService",
    ]
    assert all(type(service._sessions) is SessionService for service in built)
