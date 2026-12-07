"""Helpers for the Google-link integration tests (spec ``google-account-link``).

``start_link`` asks the app to start a link for one ``Browser`` and tells ``FakeGoogle``
the PKCE challenge and nonce of that flow; ``finish_link`` sends what Google would hand
back to the callback page. Every request carries the CSRF header, as the frontend does.
``google_records`` reads back the audit records of linking and changing.
"""

import uuid
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent, summary_view
from tests.factories.accounts import PLAIN
from tests.support.browser import Browser
from tests.support.google_oidc import FakeGoogle
from tests.support.users import audit_rows

__all__ = [
    "GOOGLE_ACTIONS",
    "LINK_AUTHORIZATIONS",
    "LINKS",
    "emails_of",
    "finish_link",
    "google_records",
    "link",
    "start_link",
]

GOOGLE_ACTIONS = ("user.google_linked", "user.google_changed")
"""The two audit actions of linking and changing the linked Google account."""

LINK_AUTHORIZATIONS = "/api/v1/google-link-authorizations"
LINKS = "/api/v1/google-links"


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


async def google_records(db: AsyncSession, target: uuid.UUID | None = None) -> list[AuditEvent]:
    """Return the link and change audit records, of ``target`` only when given, oldest first."""
    return [row for row in await audit_rows(db, target) if row.action in GOOGLE_ACTIONS]


def emails_of(event: AuditEvent) -> tuple[str | None, str | None]:
    """Return the record's previous and new Google Email, read through ``summary_view``."""
    details = summary_view(event).details
    return details["previous_google_email"].value, details["new_google_email"].value
