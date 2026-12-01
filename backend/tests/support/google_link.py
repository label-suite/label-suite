"""Helpers for the Google-link integration tests (spec ``google-account-link``).

``start_link`` asks the app to start a link for one ``Browser`` and tells ``FakeGoogle``
the PKCE challenge and nonce of that flow; ``finish_link`` sends what Google would hand
back to the callback page. Every request carries the CSRF header, as the frontend does.
"""

from typing import Any

import httpx

from tests.factories.accounts import PLAIN
from tests.support.browser import Browser
from tests.support.google_oidc import FakeGoogle

__all__ = ["LINK_AUTHORIZATIONS", "LINKS", "finish_link", "link", "start_link"]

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
