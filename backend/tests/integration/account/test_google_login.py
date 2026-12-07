"""Integration tests for Google sign-in (task 4.3, spec ``account-login``).

The app runs its real ``GoogleOidcClient``; ``FakeGoogle`` stands in for Google at the
network boundary only (design D5). Covers the four Google requirements: starting the
flow, signing in or linking an existing account only, the one rejection, and the
quiet ``400`` when the flow does not verify.
"""

import json
import time
import uuid

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.cookies import OIDC_FLOW_COOKIE
from app.core.tokens import AccessTokenCodec, TokenKeys, sign_payload
from app.modules.account.models import User
from app.modules.account.repository import UserRepository
from app.modules.account.service import SessionService, UserDeletionService
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import PLAIN, add_user, reload_user
from tests.support.browser import SESSION_COOKIES, Browser, cleared, set_cookies
from tests.support.google_link import google_records
from tests.support.google_oidc import CLIENT_ID, REDIRECT_URI, FakeGoogle

pytestmark = pytest.mark.integration

AUTHORIZE = "/api/v1/google-authorization"
COMPLETE = "/api/v1/google-sessions"
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
FLOW_KEY = KEYS.oidc_flow
REJECTED = (
    "You can't sign in with this Google account. "
    "If you need an account, ask an administrator to invite you."
)


async def _complete(browser: Browser, google: FakeGoogle, **override: str) -> httpx.Response:
    started = await browser.request("GET", AUTHORIZE)
    assert started.status_code == 200
    query = google.remember(started.json()["data"]["authorizationUrl"])
    body = {"code": "4/test-code", "state": query["state"], **override}
    return await browser.request("POST", COMPLETE, json=body)


async def _count(db: AsyncSession) -> int:
    return await UserRepository(db).count()


async def test_starting_returns_only_the_url_and_sets_the_flow_cookie(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-01-S19] Starting Google sign-in returns only the URL and sets the flow cookie."""

    response = await google_client.get(AUTHORIZE)

    assert response.status_code == 200
    data = response.json()["data"]
    assert set(data) == {"authorizationUrl"}
    query = google.remember(data["authorizationUrl"])
    assert data["authorizationUrl"].startswith("https://accounts.google.com/")
    assert query["code_challenge_method"] == "S256"
    assert query["client_id"] == CLIENT_ID
    assert query["redirect_uri"] == REDIRECT_URI
    assert query["state"] and query["nonce"] and query["code_challenge"]
    value, attributes = set_cookies(response)[OIDC_FLOW_COOKIE]
    assert attributes["max-age"] == "600"
    assert "httponly" in attributes and "secure" in attributes
    assert value not in response.text


async def test_without_google_configured_both_endpoints_refuse(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    started = await client.get(AUTHORIZE)
    completed = await client.post(COMPLETE, json={"code": "c", "state": "s"})

    for response in (started, completed):
        assert (response.status_code, response.json()["code"]) == (
            409,
            "ACCOUNT_GOOGLE_UNAVAILABLE",
        )
    assert OIDC_FLOW_COOKIE not in set_cookies(started)


async def test_a_linked_account_signs_in_even_with_another_email(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-01-S24] A linked account signs in even when the Google email differs."""

    await add_user(account_db, email="platform@example.com", google_subject="google-sub-1")
    google.email = "someone-else@gmail.com"
    browser = Browser(google_client)

    response = await _complete(browser, google)

    assert response.status_code == 201
    assert response.headers["Location"] == "/api/v1/current-session"
    assert response.json()["data"]["user"]["email"] == "platform@example.com"
    assert set(SESSION_COOKIES) <= set(set_cookies(response))
    assert OIDC_FLOW_COOKIE in cleared(response)
    assert (await browser.me()).status_code == 200
    (exchange,) = google.exchanges
    assert exchange["code"] == "4/test-code"
    assert exchange["code_verifier"]


async def test_a_verified_email_links_the_account_and_signs_other_devices_out(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-01-S26][01-05-S20] A verified email links an account with no Google link yet.

    The account has no Google link yet; linking it signs other devices out and writes
    exactly one ``user.google_linked``.
    """

    user = await add_user(audit_db)
    other_device = Browser(google_client)
    assert (await other_device.sign_in()).status_code == 201
    browser = Browser(google_client)

    response = await _complete(browser, google)

    assert response.status_code == 201
    linked = await reload_user(audit_db, user.id)
    assert linked.google_subject == "google-sub-1"
    assert linked.hashed_password is None
    assert linked.credential_version == 1
    assert (await browser.me()).status_code == 200
    assert (await other_device.me()).json()["code"] == "AUTH_REQUIRED"
    assert (await other_device.refresh()).json()["code"] == "ACCOUNT_SESSION_INVALID"
    password = await Browser(google_client).sign_in("user@example.com", PLAIN)
    assert password.json()["code"] == "ACCOUNT_INVALID_CREDENTIALS"
    assert [r.action for r in await google_records(audit_db, user.id)] == ["user.google_linked"]


async def test_a_deactivated_account_with_the_same_email_is_not_linked(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    user = await add_user(account_db, is_active=False)

    response = await _complete(Browser(google_client), google)

    assert (response.status_code, response.json()["code"]) == (401, "ACCOUNT_GOOGLE_REJECTED")
    unchanged = await reload_user(account_db, user.id)
    assert unchanged.google_subject is None
    assert unchanged.hashed_password is not None


async def _deleted_link(db: AsyncSession) -> None:
    """Link ``google-sub-1`` to an inactive account, then delete it the way an admin does."""
    actor = await add_user(db, email="admin@example.com", role="super_admin")
    linked = await add_user(db, google_subject="google-sub-1", is_active=False)
    sessions = SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    principal = Principal(user_id=actor.id, session_id=actor.id, role="super_admin")
    await UserDeletionService(db, sessions=sessions).delete(principal, linked.id)


async def _rejection(
    google_client: httpx.AsyncClient, db: AsyncSession, google: FakeGoogle, case: str
) -> tuple[httpx.Response, int]:
    """Prepare ``case``, complete a sign-in and return the response and the prior count."""
    if case == "no account":
        google.email = "stranger@example.com"
    elif case == "unverified":
        await add_user(db)
        google.email_verified = False
    elif case == "linked but deactivated":
        await add_user(db, google_subject="google-sub-1", is_active=False)
    elif case == "linked account deleted":
        await _deleted_link(db)
    elif case == "same email but deactivated":
        await add_user(db, is_active=False)
    before = await _count(db)
    return await _complete(Browser(google_client), google), before


REJECTIONS = [
    "no account",
    "unverified",
    "linked but deactivated",
    "linked account deleted",
    "same email but deactivated",
]


@pytest.mark.parametrize("case", REJECTIONS)
async def test_every_rejection_is_the_same_401_and_creates_no_account(
    audit_db: AsyncSession, google_client: httpx.AsyncClient, google: FakeGoogle, case: str
) -> None:
    """[01-01-S21][01-01-S22][01-01-S27][01-01-S28] Every rejection is the same 401.

    ``audit_db`` because the deleted case leaves a ``user.deleted`` record behind.
    """

    response, before = await _rejection(google_client, audit_db, google, case)

    body = response.json()
    assert response.status_code == 401
    assert (body["code"], body["message"]) == ("ACCOUNT_GOOGLE_REJECTED", REJECTED)
    assert body["data"] is None and body["errors"] is None
    assert "@example.com" not in response.text
    assert not set(SESSION_COOKIES) & set(set_cookies(response))
    assert OIDC_FLOW_COOKIE in cleared(response)
    assert await _count(audit_db) == before
    if case == "linked account deleted":
        linked = await UserRepository(audit_db).get_by_google_subject("google-sub-1")
        assert linked is None


async def test_an_unverified_email_does_not_link(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-01-S22] An unverified Google email does not link the account."""

    await _rejection(google_client, account_db, google, "unverified")

    user = await UserRepository(account_db).get_by_email("user@example.com")
    assert user is not None
    assert (await reload_user(account_db, user.id)).google_subject is None


async def _assert_flow_invalid(response: httpx.Response) -> None:
    assert (response.status_code, response.json()["code"]) == (400, "ACCOUNT_GOOGLE_FLOW_INVALID")
    assert not set(SESSION_COOKIES) & set(set_cookies(response))
    assert OIDC_FLOW_COOKIE in cleared(response)


async def test_a_state_that_differs_from_the_flow_cookie_is_400(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    await add_user(account_db, google_subject="google-sub-1")

    await _assert_flow_invalid(await _complete(Browser(google_client), google, state="other"))
    assert google.exchanges == []


async def test_a_missing_or_forged_flow_cookie_is_400(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    browser = Browser(google_client)
    started = await browser.request("GET", AUTHORIZE)
    state = google.remember(started.json()["data"]["authorizationUrl"])["state"]
    body = {"code": "4/test-code", "state": state}
    forged = Browser(google_client)
    forged.cookies = {OIDC_FLOW_COOKIE: browser.cookies[OIDC_FLOW_COOKIE] + "x"}

    await _assert_flow_invalid(await Browser(google_client).request("POST", COMPLETE, json=body))
    await _assert_flow_invalid(await forged.request("POST", COMPLETE, json=body))


@pytest.mark.parametrize("failure", ["exchange", "audience", "nonce"])
async def test_an_answer_from_google_that_does_not_verify_is_400(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle, failure: str
) -> None:
    await add_user(account_db, google_subject="google-sub-1")
    browser = Browser(google_client)
    started = await browser.request("GET", AUTHORIZE)
    state = google.remember(started.json()["data"]["authorizationUrl"])["state"]
    if failure == "exchange":
        google.fail_exchange = True
    elif failure == "audience":
        google.audience = "someone-else.apps.googleusercontent.com"
    else:
        google.nonce = "not-the-nonce"

    response = await browser.request("POST", COMPLETE, json={"code": "c", "state": state})

    await _assert_flow_invalid(response)


async def test_the_completion_body_is_validated(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    response = await google_client.post(COMPLETE, json={"state": "s", "extra": 1})

    assert (response.status_code, response.json()["code"]) == (422, "VALIDATION_FAILED")


# --- the displayed Google Email and link flows (profile-settings 7.2) --------------------


async def test_01_04_s71_signing_in_records_the_new_google_email(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S71] Signing in with Google records the Email Google now reports."""
    user = await add_user(account_db, google_subject="google-sub-1")
    await account_db.execute(
        update(User)
        .where(User.id == user.id)
        .values(google_email="old.name@gmail.com", avatar_url=f"webp:{'a' * 32}-{'b' * 32}")
    )
    await account_db.commit()
    google.email = "New.Name@gmail.com"
    browser = Browser(google_client)

    response = await _complete(browser, google)

    assert response.status_code == 201
    assert set(response.json()["data"]) == {"user"}
    assert set(response.json()["data"]["user"]) == {"id", "name", "email", "role", "avatarUrl"}
    profile = (await browser.request("GET", "/api/v1/current-profile")).json()["data"]
    assert (profile["googleLinked"], profile["googleEmail"]) == (True, "new.name@gmail.com")
    assert profile["avatarUrl"].startswith("/api/v1/current-profile-avatar?v=")
    assert response.json()["data"]["user"]["avatarUrl"] == profile["avatarUrl"]


async def test_an_unchanged_google_email_is_kept(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    user = await add_user(account_db, google_subject="google-sub-1")
    google.email = "user@example.com"

    assert (await _complete(Browser(google_client), google)).status_code == 201

    assert (await reload_user(account_db, user.id)).google_email == "user@example.com"


async def test_linking_on_sign_in_records_the_google_email(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    user = await add_user(audit_db, email="amy@example.com")
    google.email = "amy@example.com"

    assert (await _complete(Browser(google_client), google)).status_code == 201

    linked = await reload_user(audit_db, user.id)
    assert (linked.google_subject, linked.google_email) == ("google-sub-1", "amy@example.com")


async def test_a_link_flow_cookie_cannot_sign_in(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    user = await add_user(account_db)
    payload = {
        "state": "link.abc",
        "nonce": "n",
        "verifier": "v",
        "exp": int(time.time()) + 600,
        "intent": "link",
        "userId": str(user.id),
        "sessionId": str(uuid.uuid4()),
    }
    browser = Browser(google_client)
    browser.cookies[OIDC_FLOW_COOKIE] = sign_payload(FLOW_KEY, json.dumps(payload))

    response = await browser.request("POST", COMPLETE, json={"code": "4/c", "state": "link.abc"})

    assert (response.status_code, response.json()["code"]) == (400, "ACCOUNT_GOOGLE_FLOW_INVALID")
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    assert not set(SESSION_COOKIES) & set(set_cookies(response))
    assert google.exchanges == []
    assert (await reload_user(account_db, user.id)).google_subject is None


async def test_the_sign_in_state_never_carries_the_link_prefix(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    response = await google_client.get(AUTHORIZE)

    query = google.remember(response.json()["data"]["authorizationUrl"])
    assert not query["state"].startswith("link.")
