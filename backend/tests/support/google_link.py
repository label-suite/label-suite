"""Helpers for the Google-link integration tests (spec ``google-account-link``).

``start_link`` asks the app to start a link for one ``Browser`` and tells ``FakeGoogle``
the PKCE challenge and nonce of that flow; ``finish_link`` sends what Google would hand
back to the callback page. ``start_change``, ``finish_change`` and ``change`` do the same
for changing the linked Google account. Every request carries the CSRF header, as the frontend does.
``google_records`` reads back the audit records of linking and changing.
``direct_change`` finishes a change on a directly built ``GoogleAccountChangeService`` at
an injected moment, with optional replacements for its session service and repository.
"""

import secrets
import uuid
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

import httpx
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent, summary_view
from app.core.auth import Principal
from app.core.celery_app import create_celery_app
from app.core.passwords import PasswordHasher
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.mail import MailService
from app.modules.account.models import User
from app.modules.account.repository import UserRepository
from app.modules.account.service import (
    GoogleAccountChangeService,
    GoogleChangeNotice,
    GoogleFlowBinding,
    GoogleOidcFlow,
    ReauthLimitService,
    SessionRevocation,
    SessionService,
)
from app.modules.account.service.google_change_mail import GoogleChangeMailComposer
from tests.conftest import TEST_AUTH_SECRET, make_test_settings
from tests.factories.accounts import PLAIN
from tests.support.browser import Browser
from tests.support.clock import fake_utc_now
from tests.support.google_oidc import CLIENT_ID, REDIRECT_URI, FakeGoogle
from tests.support.lockout import FakeLoginFailureStore
from tests.support.mail import worker_settings
from tests.support.profile import set_user, signed_in
from tests.support.users import audit_rows

__all__ = [
    "CHANGES",
    "KEYS",
    "NEW_SUB",
    "OLD_SUB",
    "changed",
    "google_sign_in",
    "linked",
    "CHANGE_AUTHORIZATIONS",
    "GOOGLE_ACTIONS",
    "LINK_AUTHORIZATIONS",
    "LINKS",
    "change",
    "direct_change",
    "google_flow",
    "principal_of",
    "emails_of",
    "finish_change",
    "finish_link",
    "google_records",
    "link",
    "start_change",
    "start_link",
]

GOOGLE_ACTIONS = ("user.google_linked", "user.google_changed")
"""The two audit actions of linking and changing the linked Google account."""

LINK_AUTHORIZATIONS = "/api/v1/google-link-authorizations"
LINKS = "/api/v1/google-links"
CHANGE_AUTHORIZATIONS = "/api/v1/google-link-change-authorizations"
CHANGES = "/api/v1/google-link-changes"


async def start_link(
    browser: Browser, body: dict[str, Any] | None = None, **headers: str
) -> httpx.Response:
    """``POST /api/v1/google-link-authorizations``; the current password by default."""
    payload = {"currentPassword": PLAIN} if body is None else body
    return await browser.request(
        "POST", LINK_AUTHORIZATIONS, json=payload, csrf=True, headers=headers
    )


async def finish_link(browser: Browser, state: str, *, csrf: bool = True) -> httpx.Response:
    """``POST /api/v1/google-links`` with Google's code and ``state``."""
    body = {"code": "4/test-code", "state": state}
    return await browser.request("POST", LINKS, json=body, csrf=csrf)


async def link(browser: Browser, google: FakeGoogle) -> tuple[httpx.Response, str]:
    """Start a link and return the started response and the ``state`` Google will echo."""
    started = await start_link(browser)
    assert started.status_code == 200, started.text
    query = google.remember(started.json()["data"]["authorizationUrl"])
    return started, query["state"]


async def start_change(
    browser: Browser, body: dict[str, Any] | None = None, **headers: str
) -> httpx.Response:
    """``POST /api/v1/google-link-change-authorizations``; the current password by default."""
    payload = {"currentPassword": PLAIN} if body is None else body
    return await browser.request(
        "POST", CHANGE_AUTHORIZATIONS, json=payload, csrf=True, headers=headers
    )


async def finish_change(browser: Browser, state: str, *, csrf: bool = True) -> httpx.Response:
    """``POST /api/v1/google-link-changes`` with Google's code and ``state``."""
    body = {"code": "4/test-code", "state": state}
    return await browser.request("POST", CHANGES, json=body, csrf=csrf)


async def change(browser: Browser, google: FakeGoogle) -> tuple[httpx.Response, str]:
    """Start a change and return the started response and the ``state`` Google will echo."""
    started = await start_change(browser)
    assert started.status_code == 200, started.text
    query = google.remember(started.json()["data"]["authorizationUrl"])
    return started, query["state"]


async def google_records(db: AsyncSession, target: uuid.UUID | None = None) -> list[AuditEvent]:
    """Return the link and change audit records, of ``target`` only when given, oldest first."""
    return [row for row in await audit_rows(db, target) if row.action in GOOGLE_ACTIONS]


def emails_of(event: AuditEvent) -> tuple[str | None, str | None]:
    """Return the record's previous and new Google Email, read through ``summary_view``."""
    details = summary_view(event).details
    return details["previous_google_email"].value, details["new_google_email"].value


KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
OLD_SUB, NEW_SUB = "google-sub-old", "google-sub-new"
"""The Google account linked before a change, and the one it is changed to."""


async def linked(
    client: httpx.AsyncClient, db: AsyncSession, *, email: str = "user@example.com"
) -> tuple[Browser, User]:
    """Sign in an account linked to ``OLD_SUB`` (``old.name@gmail.com``) with a password."""
    browser, user = await signed_in(client, db, email=email, google_subject=OLD_SUB)
    await set_user(db, user.id, google_email="old.name@gmail.com")
    return browser, user


async def changed(browser: Browser, google: FakeGoogle, **claims: Any) -> httpx.Response:
    """Start a change and finish it with Google verifying ``NEW_SUB`` and ``claims``."""
    _, state = await change(browser, google)
    google.subject, google.email = NEW_SUB, "new.name@gmail.com"
    for name, value in claims.items():
        setattr(google, name, value)
    return await finish_change(browser, state)


async def google_sign_in(browser: Browser, google: FakeGoogle) -> httpx.Response:
    started = await browser.request("GET", "/api/v1/google-authorization")
    query = google.remember(started.json()["data"]["authorizationUrl"])
    body = {"code": "4/c", "state": query["state"]}
    return await browser.request("POST", "/api/v1/google-sessions", json=body)


def google_flow(tmp_path: Path) -> GoogleOidcFlow:
    """Return a ``GoogleOidcFlow`` with Google configured and the test flow key."""
    settings = make_test_settings(tmp_path).model_copy(
        update={
            "google_client_id": CLIENT_ID,
            "google_client_secret": SecretStr(secrets.token_urlsafe(24)),
            "google_redirect_uri": REDIRECT_URI,
        }
    )
    return GoogleOidcFlow(settings, KEYS.oidc_flow)


async def direct_change(
    db: AsyncSession,
    tmp_path: Path,
    google: FakeGoogle,
    principal: Principal,
    now: datetime,
    *,
    sessions: Callable[..., SessionRevocation] = SessionService,
    users: UserRepository | None = None,
) -> GoogleChangeNotice:
    """Start a change flow for ``principal`` and finish it on a directly built service.

    ``google`` must already hold the identity Google will verify. The flow is bound to
    ``principal``'s account and session, exactly as the app's own start would bind it.
    """
    flow = google_flow(tmp_path)
    binding = GoogleFlowBinding(principal.user_id, principal.session_id)
    started = await flow.begin("change", binding)
    state = google.remember(started.url)["state"]
    reauth = ReauthLimitService(
        FakeLoginFailureStore(fake_utc_now), KEYS.reauth_limit, PasswordHasher()
    )
    settings = worker_settings(tmp_path, configured=False)
    service = GoogleAccountChangeService(
        db,
        flow=flow,
        sessions=sessions(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf),
        reauth=reauth,
        composer=GoogleChangeMailComposer(),
        mail=MailService(settings, create_celery_app(settings)),
        users=users,
    )
    return await service.complete(principal, "4/c", state, started.flow_cookie, now)


def principal_of(
    user_id: uuid.UUID, session_id: uuid.UUID, role: Literal["user", "super_admin"] = "user"
) -> Principal:
    """Return the ``Principal`` of ``user_id`` signed in with ``session_id``."""
    return Principal(user_id=user_id, session_id=session_id, role=role)
