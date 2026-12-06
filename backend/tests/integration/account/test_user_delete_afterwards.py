"""What follows a deletion along the existing paths (spec 06-01, account-deletion task 3.4).

No production code changes here: the deleted account no longer signs in with its old
Email and password, a session from before it was deactivated is refused, its old Email
makes a new and unrelated account, and the released Google account links to that new
account and signs in as it. Each test deletes through the production app.
"""

import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.passwords import PasswordHasher
from tests.factories.accounts import PLAIN, add_user
from tests.support.browser import SESSION_COOKIES, Browser, set_cookies
from tests.support.google_link import finish_link, link
from tests.support.google_oidc import FakeGoogle
from tests.support.profile import assert_error, set_user, signed_in
from tests.support.registration import serve
from tests.support.users import USERS_PATH, admin, user_path

pytestmark = pytest.mark.integration

ANN = "ann@example.com"


@pytest.fixture
async def google_audit_client(
    google_app: FastAPI, audit_db: AsyncSession
) -> AsyncIterator[httpx.AsyncClient]:
    async with serve(google_app) as http:
        yield http


async def _deactivate_and_delete(browser: Browser, user_id: object) -> None:
    deactivated = await browser.request(
        "PUT", user_path(user_id, "/account-status"), json={"status": "inactive"}, csrf=True
    )
    assert deactivated.status_code == 200, deactivated.text
    deleted = await browser.request("DELETE", user_path(user_id), csrf=True)
    assert deleted.status_code == 204, deleted.text


async def test_a_deleted_account_cannot_sign_in_with_its_old_password(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S70] ``401 ACCOUNT_INVALID_CREDENTIALS``, as for a wrong password."""
    browser, _ = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email=ANN)
    await _deactivate_and_delete(browser, b.id)

    response = await Browser(audit_client).sign_in(ANN, PLAIN)
    wrong = await Browser(audit_client).sign_in("nobody@example.com", PLAIN)

    body = assert_error(response, 401, "ACCOUNT_INVALID_CREDENTIALS")
    assert body["message"] == assert_error(wrong, 401, "ACCOUNT_INVALID_CREDENTIALS")["message"]
    assert not set(SESSION_COOKIES) & set(set_cookies(response))


async def test_a_session_from_before_the_deletion_is_refused(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S85] The old cookie reads ``getCurrentSession`` as ``401 AUTH_REQUIRED``."""
    browser, _ = await admin(audit_client, audit_db)
    device, b = await signed_in(audit_client, audit_db, email=ANN)
    assert (await device.me()).status_code == 200

    await _deactivate_and_delete(browser, b.id)

    assert_error(await device.me(), 401, "AUTH_REQUIRED")


async def test_the_old_email_makes_a_new_unrelated_account(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S75] ``201``, a new ``id``, no code, only its own ``created`` record."""
    browser, _ = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email=ANN, name="Ann Lin")
    await _deactivate_and_delete(browser, b.id)

    created = await browser.request(
        "POST", USERS_PATH, json={"name": "Ann Lin", "email": ANN, "role": "user"}, csrf=True
    )

    assert created.status_code == 201, created.text
    user = created.json()["data"]["user"]
    assert user["id"] != str(b.id)
    assert (user["email"], user["deletedCode"]) == (ANN, None)
    changes = await browser.request("GET", user_path(user["id"], "/account-changes"))
    items = changes.json()["data"]["items"]
    assert [item["action"] for item in items] == ["created"]


async def test_the_released_google_account_links_to_the_new_account(
    google_audit_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[06-01-S90] C links B's former Google account; signing in with it enters C."""
    browser, _ = await admin(google_audit_client, audit_db)
    b = await add_user(audit_db, email=ANN, google_subject="google-sub-1")
    await _deactivate_and_delete(browser, b.id)
    created = await browser.request(
        "POST", USERS_PATH, json={"name": "Ann Lin", "email": ANN, "role": "user"}, csrf=True
    )
    c_id = created.json()["data"]["user"]["id"]
    await set_user(audit_db, uuid.UUID(c_id), hashed_password=await PasswordHasher().hash(PLAIN))
    device = Browser(google_audit_client)
    assert (await device.sign_in(ANN, PLAIN)).status_code == 201
    google.subject, google.email = "google-sub-1", ANN

    _, state = await link(device, google)
    linked = await finish_link(device, state)
    google_device = Browser(google_audit_client)
    started = await google_device.request("GET", "/api/v1/google-authorization")
    query = google.remember(started.json()["data"]["authorizationUrl"])
    signed = await google_device.request(
        "POST", "/api/v1/google-sessions", json={"code": "4/c", "state": query["state"]}
    )

    assert linked.status_code == 204, linked.text
    assert signed.status_code == 201, signed.text
    assert (await google_device.me()).json()["data"]["user"]["id"] == c_id
