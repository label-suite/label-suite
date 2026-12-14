"""Integration tests for ``POST /api/v1/registration-verifications`` (self-register task 4.2).

Through the production app on the test database: spec ``self-registration`` "用驗證連結建立
帳號並開始登入狀態" and "驗證連結不能用時不說明原因", and spec ``login-session`` "用驗證連結
建立帳號時開始的登入狀態與登入相同". Link lifetime, invalidation, races, the signed-in device and
the table reach are in ``test_registration_verification_links.py``; the 30-minute boundary with
an injected clock is in ``test_registration_verification_rules.py``.
"""

import secrets
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tokens import hash_token
from app.main import create_app
from app.modules.account.models import AccountRegistrationRequest
from app.modules.account.repository import UserRepository
from tests.conftest import make_test_settings
from tests.factories.accounts import add_user, sessions_of
from tests.support.browser import SESSION_COOKIES, Browser, set_cookies
from tests.support.lockout import FakeLoginFailureStore
from tests.support.mail import PublishSpy
from tests.support.registration import (
    BODY,
    VERIFICATIONS_PATH,
    masked,
    registration_rows,
    serve,
    submitted_token,
    user_count,
)

pytestmark = pytest.mark.integration

NEW_EMAIL = "fresh@example.com"
UNUSABLE_ZH = "連結無法使用，請重新申請"
UNUSABLE_EN = "This link can no longer be used. Please request a new one."


async def _verify(http: httpx.AsyncClient, token: str, **headers: str) -> httpx.Response:
    return await http.post(VERIFICATIONS_PATH, json={"token": token}, headers=headers)


def _unusable(response: httpx.Response, message: str = UNUSABLE_EN) -> None:
    assert response.status_code == 400
    envelope = response.json()
    assert (envelope["code"], envelope["message"], envelope["data"]) == (
        "ACCOUNT_LINK_UNUSABLE",
        message,
        None,
    )
    assert response.headers.get_list("set-cookie") == []


# --- 用驗證連結建立帳號並開始登入狀態 ----------------------------------------------------


async def test_a_usable_link_creates_the_account_and_answers_201(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-02-S18] A usable link creates the account and answers 201."""

    token = await submitted_token(registration_client, publish, " User@Example.com ")
    assert await user_count(account_db) == 0

    response = await _verify(registration_client, token)

    assert response.status_code == 201
    assert response.headers["location"] == "/api/v1/current-session"
    data = response.json()["data"]
    assert data == {
        "user": {
            "id": data["user"]["id"],
            "name": "王小明",
            "email": "user@example.com",
            "role": "user",
            "avatarUrl": None,
        }
    }
    user = await UserRepository(account_db).get_by_email("user@example.com")
    assert user is not None
    assert str(user.id) == data["user"]["id"]
    assert (user.role, user.is_active, user.is_seeder) == ("user", True, False)
    assert user.hashed_password is not None
    assert user.hashed_password.startswith("$argon2id$v=19$m=8,t=1,p=1$")  # low-cost test process
    [row] = await registration_rows(account_db)
    assert row.used_at is not None
    assert row.hashed_password == user.hashed_password
    signed_in = await Browser(registration_client).sign_in("user@example.com", BODY["password"])
    assert signed_in.status_code == 201
    wrong = await Browser(registration_client).sign_in("user@example.com", "Wrong-Horse-7")
    assert wrong.status_code == 401
    [session, _] = await sessions_of(account_db, user.id)
    text = response.text
    for absent in (
        "hashedPassword",
        "googleSubject",
        "credentialVersion",
        "isSeeder",
        str(session.id),
        str(row.id),
        row.token_hash,
        token,
    ):
        assert absent not in text


async def test_verification_sets_the_same_three_cookies_as_signing_in(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-02-S19] Verification sets the same three cookies as signing in."""

    await add_user(account_db, email="someone@example.com")
    signed_in = await Browser(registration_client).sign_in("someone@example.com")
    token = await submitted_token(registration_client, publish, NEW_EMAIL)
    browser = Browser(registration_client)

    response = await browser.request("POST", VERIFICATIONS_PATH, json={"token": token})

    assert response.status_code == 201
    created, reference = set_cookies(response), set_cookies(signed_in)
    assert set(created) == set(reference) == set(SESSION_COOKIES)
    for name in SESSION_COOKIES:
        value, attributes = created[name]
        _, expected = reference[name]
        assert {k: v for k, v in attributes.items() if k != "max-age"} == {
            k: v for k, v in expected.items() if k != "max-age"
        }
        assert abs(int(attributes["max-age"]) - int(expected["max-age"])) <= 1
        assert value not in response.text
    me = await browser.me()
    assert me.status_code == 200
    assert me.json()["data"]["user"]["email"] == NEW_EMAIL


async def test_the_session_it_starts_can_be_extended_and_signed_out(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    token = await submitted_token(registration_client, publish, NEW_EMAIL)
    browser = Browser(registration_client)
    created = await browser.request("POST", VERIFICATIONS_PATH, json={"token": token})

    extended = await browser.refresh()
    signed_out = await browser.sign_out()

    assert (created.status_code, extended.status_code, signed_out.status_code) == (201, 201, 204)
    user = await UserRepository(account_db).get_by_email(NEW_EMAIL)
    assert user is not None
    [session] = await sessions_of(account_db, user.id)
    assert session.logged_out_at is not None


async def test_a_mailed_link_still_works_after_the_mail_service_is_removed(
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    tmp_path: Path,
) -> None:
    """A mailed link still works after the mail service is removed."""

    token = await submitted_token(registration_client, publish, NEW_EMAIL)
    restarted = create_app(make_test_settings(tmp_path))
    store = FakeLoginFailureStore()
    restarted.state.login_failure_store = store
    restarted.state.reauth_attempt_store = store
    restarted.state.email_change_limit_store = store
    assert not restarted.state.settings.mail_configured()
    assert restarted.state.settings.public_base_url is None

    async with serve(restarted) as http:
        response = await _verify(http, token)

    assert response.status_code == 201
    assert await user_count(account_db) == 1


# --- 驗證連結不能用時不說明原因 ----------------------------------------------------------


async def test_every_unusable_link_answers_the_same_bytes(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """Every unusable link answers the same bytes."""

    used = await submitted_token(registration_client, publish, "used@example.com")
    assert (await _verify(registration_client, used)).status_code == 201
    invalidated = await submitted_token(registration_client, publish, "again@example.com")
    await submitted_token(registration_client, publish, "again@example.com")
    expired = await submitted_token(registration_client, publish, "late@example.com")
    await account_db.execute(
        update(AccountRegistrationRequest)
        .where(AccountRegistrationRequest.token_hash == hash_token(expired))
        .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    await account_db.commit()
    never = secrets.token_urlsafe(32)

    responses = [
        await _verify(registration_client, token) for token in (expired, used, invalidated, never)
    ]

    for response in responses:
        _unusable(response)
    assert len({masked(response) for response in responses}) == 1
    assert await user_count(account_db) == 1


async def test_the_unusable_message_follows_the_request_language(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    response = await _verify(registration_client, "never-issued", **{"Accept-Language": "zh-TW"})

    _unusable(response, UNUSABLE_ZH)


async def test_a_link_whose_email_got_an_account_meanwhile_is_unusable(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """A link whose email got an account meanwhile is unusable."""

    token = await submitted_token(registration_client, publish, NEW_EMAIL)
    existing = await add_user(account_db, email=NEW_EMAIL, name="被邀請的人")

    response = await _verify(registration_client, token)

    _unusable(response)
    assert await user_count(account_db) == 1
    user = await UserRepository(account_db).get_by_email(NEW_EMAIL)
    assert user is not None and user.id == existing.id
    [row] = await registration_rows(account_db)
    assert row.used_at is None


@pytest.mark.parametrize("body", [{}, {"token": ""}, {"token": "a" * 513}])
async def test_a_missing_empty_or_too_long_token_is_422(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, body: dict[str, str]
) -> None:
    response = await registration_client.post(VERIFICATIONS_PATH, json=body)

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_FAILED"
    assert response.headers.get_list("set-cookie") == []


@pytest.mark.parametrize("token", ["a" * 512, "not a token!", "a"])
async def test_any_token_within_the_length_limit_is_judged_as_a_link(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, token: str
) -> None:
    _unusable(await _verify(registration_client, token))


async def test_a_form_encoded_body_is_refused(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    response = await registration_client.post(VERIFICATIONS_PATH, data={"token": "abc"})

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_FAILED"
