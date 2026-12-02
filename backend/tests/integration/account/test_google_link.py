"""Integration tests for linking Google from the profile (spec ``google-account-link``).

The app keeps its real ``GoogleOidcClient``; ``FakeGoogle`` answers at the network boundary
only. Starting a link checks the current password when the account has one, then sets a
flow cookie bound to this session; finishing it links the account, clears the local
password, raises the credential version and ends every session, this device's included
(system-design D2, D5). One-time password links stay usable (01-04-S88).
"""

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.cookies import OIDC_FLOW_COOKIE
from tests.factories.accounts import PLAIN, add_password_link, reload_user, sessions_of
from tests.support.browser import SESSION_COOKIES, Browser, cleared, set_cookies
from tests.support.google_link import LINKS, finish_link, link, start_link
from tests.support.google_oidc import FakeGoogle
from tests.support.profile import assert_error, set_user, signed_in, turn_off

pytestmark = pytest.mark.integration

EMAIL = "user@example.com"
NEW = "NewPass456"


# --- starting --------------------------------------------------------------------------


async def test_01_04_s93_the_right_password_starts_a_link_flow(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S93] The right current password answers the URL and sets the flow cookie."""
    browser, _ = await signed_in(google_client, account_db)

    response = await start_link(browser)

    assert response.status_code == 200
    data = response.json()["data"]
    assert set(data) == {"authorizationUrl"}
    query = google.remember(data["authorizationUrl"])
    assert data["authorizationUrl"].startswith("https://accounts.google.com/")
    assert query["state"].startswith("link.")
    assert query["code_challenge_method"] == "S256" and query["nonce"]
    cookies = set_cookies(response)
    assert cookies[OIDC_FLOW_COOKIE][1]["max-age"] == "600"
    assert not set(SESSION_COOKIES) & set(cookies)


@pytest.mark.parametrize("body", [{"currentPassword": "Wrong-Horse-7"}, {}])
async def test_01_04_s94_a_wrong_or_missing_password_starts_nothing(
    google_client: httpx.AsyncClient, account_db: AsyncSession, body: dict[str, str]
) -> None:
    """[01-04-S94] A wrong or missing current password is 400 and sets no flow cookie."""
    browser, user = await signed_in(google_client, account_db)

    response = await start_link(browser, body)

    assert_error(response, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")
    assert OIDC_FLOW_COOKIE not in set_cookies(response)
    profile = (await browser.request("GET", "/api/v1/current-profile")).json()["data"]
    assert (profile["googleLinked"], profile["hasPassword"]) == (False, True)
    assert (await reload_user(account_db, user.id)).google_subject is None


async def test_an_already_linked_account_cannot_start_and_spends_no_attempt(
    google_app: FastAPI, google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(google_client, account_db, google_subject="google-sub-9")
    store = google_app.state.reauth_attempt_store
    before = list(store.attempts)

    response = await start_link(browser, {})

    assert_error(response, 400, "ACCOUNT_GOOGLE_LINK_FAILED")
    assert OIDC_FLOW_COOKIE not in set_cookies(response)
    assert store.attempts == before


async def test_without_google_starting_is_409_and_spends_no_attempt(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(client, account_db)
    store = app.state.reauth_attempt_store
    before = list(store.attempts)

    response = await start_link(browser)

    assert_error(response, 409, "ACCOUNT_GOOGLE_UNAVAILABLE")
    assert OIDC_FLOW_COOKIE not in set_cookies(response)
    assert store.attempts == before


async def test_an_account_without_a_password_starts_without_one(
    google_app: FastAPI, google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, user = await signed_in(google_client, account_db)
    await set_user(account_db, user.id, hashed_password=None)
    store = google_app.state.reauth_attempt_store
    before = list(store.attempts)

    response = await start_link(browser, {})

    assert response.status_code == 200
    assert OIDC_FLOW_COOKIE in set_cookies(response)
    assert store.attempts == before


@pytest.mark.parametrize(
    "body", [{"currentPassword": ""}, {"currentPassword": "x" * 1025}, {"accountId": "x"}]
)
async def test_an_invalid_start_body_is_422(
    google_client: httpx.AsyncClient, account_db: AsyncSession, body: dict[str, str]
) -> None:
    browser, _ = await signed_in(google_client, account_db)

    response = await start_link(browser, body)

    assert_error(response, 422, "VALIDATION_FAILED")
    assert OIDC_FLOW_COOKIE not in set_cookies(response)


async def test_starting_needs_a_session_and_the_csrf_header(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    anonymous = await google_client.post(
        "/api/v1/google-link-authorizations", json={"currentPassword": PLAIN}
    )
    browser, _ = await signed_in(google_client, account_db)
    no_csrf = await browser.request(
        "POST", "/api/v1/google-link-authorizations", json={"currentPassword": PLAIN}
    )

    assert_error(anonymous, 401, "AUTH_REQUIRED")
    assert_error(no_csrf, 403, "CSRF_FAILED")
    assert OIDC_FLOW_COOKIE not in set_cookies(anonymous) | set_cookies(no_csrf)


async def test_with_the_edit_cell_off_neither_step_links(
    google_client: httpx.AsyncClient,
    account_db: AsyncSession,
    google: FakeGoogle,
    matrix_db: AsyncEngine,
) -> None:
    browser, user = await signed_in(google_client, account_db)
    _, state = await link(browser, google)
    await turn_off(matrix_db, "user", "account.profile.edit")

    started = await start_link(browser)
    finished = await finish_link(browser, state)

    assert_error(started, 403, "PERMISSION_DENIED")
    assert_error(finished, 403, "PERMISSION_DENIED")
    assert OIDC_FLOW_COOKIE not in set_cookies(started)
    assert (await reload_user(account_db, user.id)).google_subject is None
    assert google.exchanges == []


# --- finishing -------------------------------------------------------------------------


async def test_01_04_s63_01_05_s19_linking_ends_every_session_and_clears_the_password(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S63][01-04-S77][01-05-S19] Linking signs every device out, this one too."""
    device_a, user = await signed_in(google_client, account_db)
    device_b = Browser(google_client)
    assert (await device_b.sign_in(EMAIL)).status_code == 201
    old_cookies = dict(device_a.cookies)
    _, state = await link(device_a, google)
    google.email = "Ming.Chen@Gmail.com"

    response = await finish_link(device_a, state)

    assert response.status_code == 204
    assert response.content == b""
    assert cleared(response) == {*SESSION_COOKIES, OIDC_FLOW_COOKIE}
    stored = await reload_user(account_db, user.id)
    assert (stored.google_subject, stored.google_email) == ("google-sub-1", "ming.chen@gmail.com")
    assert (stored.hashed_password, stored.credential_version) == (None, 1)
    stale = Browser(google_client)
    stale.cookies = old_cookies
    assert_error(await stale.me(), 401, "AUTH_REQUIRED")
    assert_error(await device_b.me(), 401, "AUTH_REQUIRED")
    assert (await device_b.refresh()).status_code == 401
    assert all(s.revoked_at is not None for s in await sessions_of(account_db, user.id))
    assert all(s.logged_out_at is None for s in await sessions_of(account_db, user.id))
    password = await Browser(google_client).sign_in(EMAIL, PLAIN)
    assert_error(password, 401, "ACCOUNT_INVALID_CREDENTIALS")


async def test_01_04_s63_the_linked_google_account_signs_in(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S63] After linking, the Google account signs in."""
    browser, _ = await signed_in(google_client, account_db)
    _, state = await link(browser, google)
    assert (await finish_link(browser, state)).status_code == 204
    signed_in_with_google = Browser(google_client)

    started = await signed_in_with_google.request("GET", "/api/v1/google-authorization")
    query = google.remember(started.json()["data"]["authorizationUrl"])
    response = await signed_in_with_google.request(
        "POST", "/api/v1/google-sessions", json={"code": "4/c", "state": query["state"]}
    )

    assert response.status_code == 201


async def test_01_04_s70_another_unverified_email_still_links(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S70] A different, unverified Google Email still links."""
    browser, user = await signed_in(google_client, account_db, email="amy@example.com")
    _, state = await link(browser, google)
    google.email, google.email_verified = "amy.work@gmail.com", False

    assert (await finish_link(browser, state)).status_code == 204

    assert (await reload_user(account_db, user.id)).google_email == "amy.work@gmail.com"


async def test_01_04_s88_linking_keeps_unused_password_links_usable(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S88] An unused reset link still sets a password after linking."""
    browser, user = await signed_in(google_client, account_db)
    raw = await add_password_link(account_db, user)
    _, state = await link(browser, google)
    assert (await finish_link(browser, state)).status_code == 204
    visitor = Browser(google_client)

    check = await visitor.request("POST", "/api/v1/password-link-checks", json={"token": raw})
    redeem = await visitor.request(
        "POST", "/api/v1/password-link-redemptions", json={"token": raw, "password": NEW}
    )

    assert check.status_code == 200
    assert redeem.status_code == 200
    assert (await Browser(google_client).sign_in(EMAIL, NEW)).status_code == 201


async def test_finishing_needs_a_session_and_the_csrf_header(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    browser, user = await signed_in(google_client, account_db)
    _, state = await link(browser, google)

    anonymous = await google_client.post(LINKS, json={"code": "4/c", "state": state})
    no_csrf = await finish_link(browser, state, csrf=False)

    assert_error(anonymous, 401, "AUTH_REQUIRED")
    assert_error(no_csrf, 403, "CSRF_FAILED")
    assert OIDC_FLOW_COOKIE in browser.cookies
    assert OIDC_FLOW_COOKIE not in cleared(no_csrf)
    assert (await reload_user(account_db, user.id)).google_subject is None
    assert google.exchanges == []
