"""Integration tests for starting a change of the linked Google account (``google-account-link``).

The production app with Google configured, real authentication, CSRF and the permission
matrix. Starting checks, in this order, that Google is configured, that the account is
linked and has a local password (neither spends an attempt), and the current password
under the per-session attempt limit shared with changing the password, linking and
changing the Email; only then is a ``change`` flow bound to this session issued
(system-design §Scenario「更換前現有密碼錯誤」). ``FakeGoogle`` only reads the
authorisation URL here; nothing reaches Google.
"""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.cookies import OIDC_FLOW_COOKIE
from tests.factories.accounts import PLAIN, reload_user
from tests.support.browser import SESSION_COOKIES, Browser, set_cookies
from tests.support.clock import set_fake_now
from tests.support.email_change import submit
from tests.support.google_link import CHANGE_AUTHORIZATIONS, start_change
from tests.support.google_oidc import FakeGoogle
from tests.support.profile import assert_error, set_user, signed_in, turn_off

pytestmark = pytest.mark.integration

EMAIL = "user@example.com"
OLD_SUB = "google-sub-old"
WRONG = "Wrong-Horse-7"
T0 = datetime(2026, 12, 7, 6, 0, tzinfo=UTC)
CHANGE_FAILED = {
    "en": "Your Google account was not changed. Please try again.",
    "zh-TW": "沒有更換 Google 帳號，請再試一次",
}


@pytest.fixture(autouse=True)
def frozen_clock() -> Iterator[None]:
    set_fake_now(T0)
    yield
    set_fake_now(T0)


async def _linked(client: httpx.AsyncClient, db: AsyncSession, **extra: Any) -> Browser:
    """Sign in an account linked to ``OLD_SUB`` with a local password."""
    browser, user = await signed_in(client, db, google_subject=OLD_SUB, **extra)
    await set_user(db, user.id, google_email="old.name@gmail.com")
    return browser


async def _profile(browser: Browser) -> dict[str, Any]:
    data: dict[str, Any] = (await browser.request("GET", "/api/v1/current-profile")).json()["data"]
    return data


async def test_starting_a_change_returns_google_url_with_a_change_state(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """The right current password answers Google's URL and sets a change flow cookie."""
    browser = await _linked(google_client, account_db)

    response = await start_change(browser)

    assert response.status_code == 200
    data = response.json()["data"]
    assert set(data) == {"authorizationUrl"}
    assert data["authorizationUrl"].startswith("https://accounts.google.com/")
    query = google.remember(data["authorizationUrl"])
    assert query["state"].startswith("change.") and len(query["state"]) == 50
    assert query["nonce"] and query["code_challenge_method"] == "S256"
    cookies = set_cookies(response)
    assert cookies[OIDC_FLOW_COOKIE][1]["max-age"] == "600"
    assert not set(SESSION_COOKIES) & set(cookies)


async def test_01_04_s140_an_account_without_a_password_cannot_start(
    google_app: FastAPI, google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S140] Linked without a local password: 400, no cookie, no attempt spent."""
    browser, user = await signed_in(google_client, account_db, google_subject=OLD_SUB)
    await set_user(account_db, user.id, hashed_password=None, google_email="old.name@gmail.com")
    store = google_app.state.reauth_attempt_store
    before = list(store.attempts)

    response = await start_change(browser, {"currentPassword": "anything"})

    body = assert_error(response, 400, "ACCOUNT_GOOGLE_CHANGE_FAILED")
    assert (body["data"], body["errors"]) == (None, None)
    assert OIDC_FLOW_COOKIE not in set_cookies(response)
    assert store.attempts == before
    profile = await _profile(browser)
    assert (profile["googleLinked"], profile["googleEmail"]) == (True, "old.name@gmail.com")
    assert (await reload_user(account_db, user.id)).google_subject == OLD_SUB


async def test_an_account_not_linked_cannot_start_a_change(
    google_app: FastAPI, google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(google_client, account_db)
    before = list(google_app.state.reauth_attempt_store.attempts)

    response = await start_change(browser)

    assert_error(response, 400, "ACCOUNT_GOOGLE_CHANGE_FAILED")
    assert OIDC_FLOW_COOKIE not in set_cookies(response)
    assert google_app.state.reauth_attempt_store.attempts == before


async def test_without_google_a_change_cannot_start(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser = await _linked(client, account_db)

    response = await start_change(browser)

    assert_error(response, 409, "ACCOUNT_GOOGLE_UNAVAILABLE")
    assert OIDC_FLOW_COOKIE not in set_cookies(response)


async def test_starting_a_change_needs_a_session_and_the_csrf_header(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    anonymous = await google_client.post(CHANGE_AUTHORIZATIONS, json={"currentPassword": PLAIN})
    browser = await _linked(google_client, account_db)
    no_csrf = await browser.request("POST", CHANGE_AUTHORIZATIONS, json={"currentPassword": PLAIN})

    assert_error(anonymous, 401, "AUTH_REQUIRED")
    assert_error(no_csrf, 403, "CSRF_FAILED")
    assert OIDC_FLOW_COOKIE not in set_cookies(anonymous) | set_cookies(no_csrf)


async def test_with_the_edit_cell_off_a_change_cannot_start(
    google_client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    browser = await _linked(google_client, account_db)
    await turn_off(matrix_db, "user", "account.profile.edit")

    response = await start_change(browser)

    assert_error(response, 403, "PERMISSION_DENIED")
    assert OIDC_FLOW_COOKIE not in set_cookies(response)
    profile = await _profile(browser)
    assert profile["googleEmail"] == "old.name@gmail.com"


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"currentPassword": None},
        {"currentPassword": ""},
        {"currentPassword": "x" * 1025},
        {"currentPassword": "x", "userId": "00000000-0000-0000-0000-000000000001"},
    ],
    ids=["missing", "null", "empty", "too-long", "unknown-field"],
)
async def test_an_invalid_start_body_is_422(
    google_client: httpx.AsyncClient, account_db: AsyncSession, body: dict[str, Any]
) -> None:
    browser = await _linked(google_client, account_db)

    response = await start_change(browser, body)

    assert_error(response, 422, "VALIDATION_FAILED")
    assert OIDC_FLOW_COOKIE not in set_cookies(response)
    assert "x" * 1025 not in response.text


async def test_an_annotators_change_start_holds_no_answer_or_task_data(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[答案隔離] A platform member's answer is the URL alone: no task or answer data."""
    browser = await _linked(google_client, account_db)

    response = await start_change(browser)

    assert set(response.json()["data"]) == {"authorizationUrl"}
    for word in ("answer", "groundTruth", "gold", "testSet", "task", "dataset", "annotation"):
        assert word not in response.text


async def test_01_04_s142_a_wrong_password_starts_nothing(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S142] A wrong current password is 400 with no flow cookie; nothing changes."""
    browser = await _linked(google_client, account_db)

    response = await start_change(browser, {"currentPassword": WRONG})

    body = assert_error(response, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")
    assert body["data"] is None
    assert OIDC_FLOW_COOKIE not in set_cookies(response)
    profile = await _profile(browser)
    assert (profile["googleEmail"], profile["hasPassword"]) == ("old.name@gmail.com", True)


async def test_01_04_s143_a_limited_session_cannot_start_even_with_the_right_password(
    google_mail_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[01-04-S143] Six wrong on the password and four on the Email: 429, no cookie."""
    browser = await _linked(google_mail_client, audit_db)
    for _ in range(6):
        body = {"currentPassword": WRONG, "newPassword": "NewPass456"}
        wrong = await browser.request("PUT", "/api/v1/current-password", json=body, csrf=True)
        assert_error(wrong, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")
    for _ in range(4):
        wrong = await submit(browser, "new@example.com", WRONG)
        assert_error(wrong, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")

    response = await start_change(browser)

    assert_error(response, 429, "ACCOUNT_REAUTH_LIMITED")
    assert "Retry-After" not in response.headers
    assert OIDC_FLOW_COOKIE not in set_cookies(response)


async def test_wrong_answers_on_a_change_count_toward_the_shared_limit(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Ten wrong on the change limit the password change; another session still starts."""
    browser = await _linked(google_client, account_db)
    for _ in range(10):
        wrong = await start_change(browser, {"currentPassword": WRONG})
        assert_error(wrong, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")
    body = {"currentPassword": PLAIN, "newPassword": "NewPass456"}

    limited = await browser.request("PUT", "/api/v1/current-password", json=body, csrf=True)
    other = Browser(google_client)
    assert (await other.sign_in(EMAIL, PLAIN)).status_code == 201

    assert_error(limited, 429, "ACCOUNT_REAUTH_LIMITED")
    assert (await start_change(other)).status_code == 200


@pytest.mark.parametrize("language", ["zh-TW", "en"])
async def test_the_change_failed_message_follows_the_language(
    google_client: httpx.AsyncClient, account_db: AsyncSession, language: str
) -> None:
    browser, _ = await signed_in(google_client, account_db)

    response = await start_change(browser, **{"Accept-Language": language})

    body = assert_error(response, 400, "ACCOUNT_GOOGLE_CHANGE_FAILED")
    assert body["message"] == CHANGE_FAILED[language]
    assert response.headers["Content-Language"] == language
