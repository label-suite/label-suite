"""Integration tests for the links of ``POST /api/v1/registration-verifications`` (task 4.2).

Through the production app on the test database: spec ``self-registration`` "驗證連結的效期與
作廢" (the HTTP side), "排不進佇列時舊連結不復原", "已登入的人點驗證連結照常處理" (backend side)
and the verification half of "註冊不碰任務資料"; spec ``login-session`` "新註冊的帳號取代這一台
原本的登入狀態" and "被新註冊的帳號取代不記成登出"; spec ``csrf-protection`` "已登入時點驗證連結
不被 CSRF 擋下".
"""

import asyncio
import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from kombu.exceptions import OperationalError
from sqlalchemy import Connection, event, insert, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cookies import ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE
from app.core.tokens import hash_token
from app.modules.account.models import AccountRegistrationRequest, User
from tests.factories.accounts import add_user, sessions_of
from tests.support.browser import SESSION_COOKIES, Browser, set_cookies
from tests.support.mail import PublishSpy
from tests.support.registration import (
    BODY,
    REGISTRATIONS_PATH,
    VERIFICATIONS_PATH,
    registration_rows,
    submitted_token,
    user_count,
)

pytestmark = pytest.mark.integration

NEW_EMAIL = "fresh@example.com"
STORED_HASH = "$argon2id$stand-in"
UNUSABLE_EN = "This link can no longer be used. Please request a new one."


async def _verify(http: httpx.AsyncClient, token: str, **headers: str) -> httpx.Response:
    return await http.post(VERIFICATIONS_PATH, json={"token": token}, headers=headers)


async def _expire_all(db: AsyncSession) -> None:
    """Move every request's expiry into the past, as if the link had been mailed long ago."""
    await db.execute(
        update(AccountRegistrationRequest).values(
            expires_at=datetime.now(UTC) - timedelta(minutes=1)
        )
    )
    await db.commit()


def _unusable(response: httpx.Response) -> None:
    assert response.status_code == 400
    envelope = response.json()
    assert (envelope["code"], envelope["message"], envelope["data"]) == (
        "ACCOUNT_LINK_UNUSABLE",
        UNUSABLE_EN,
        None,
    )
    assert response.headers.get_list("set-cookie") == []


# --- 驗證連結的效期與作廢（HTTP 那一側） ---------------------------------------------


async def test_a_second_post_of_the_same_link_is_unusable_and_replays_no_session(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-02-S55] A second post of the same link is unusable and replays no session."""

    token = await submitted_token(registration_client, publish, NEW_EMAIL)

    first = await _verify(registration_client, token)
    second = await _verify(registration_client, token)

    assert first.status_code == 201
    _unusable(second)
    assert await user_count(account_db) == 1


async def test_a_resubmission_leaves_only_the_newest_link_usable(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-02-S56] A resubmission leaves only the newest link usable."""

    older = await submitted_token(registration_client, publish, NEW_EMAIL)
    newer = await submitted_token(registration_client, publish, NEW_EMAIL)

    refused = await _verify(registration_client, older)
    assert await user_count(account_db) == 0
    created = await _verify(registration_client, newer)

    _unusable(refused)
    assert created.status_code == 201
    assert await user_count(account_db) == 1


async def test_once_the_account_exists_no_other_link_for_the_email_works(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """Once the account exists no other link for the email works."""

    token = await submitted_token(registration_client, publish, NEW_EMAIL)
    assert (await _verify(registration_client, token)).status_code == 201
    # The existing-account mail carries no link, so plant an open row with a known token.
    other = secrets.token_urlsafe(32)
    now = datetime.now(UTC)
    account_db.add(
        AccountRegistrationRequest(
            email=NEW_EMAIL,
            name="另一次送出",
            hashed_password=STORED_HASH,
            token_hash=hash_token(other),
            expires_at=now + timedelta(minutes=30),
            created_at=now,
        )
    )
    await account_db.commit()

    response = await _verify(registration_client, other)

    _unusable(response)
    assert await user_count(account_db) == 1
    assert all(
        row.used_at is not None
        or row.invalidated_at is not None
        or row.token_hash == hash_token(other)
        for row in await registration_rows(account_db)
    )


async def test_two_tabs_posting_one_link_together_create_one_account(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    token = await submitted_token(registration_client, publish, NEW_EMAIL)

    responses = await asyncio.gather(
        _verify(registration_client, token), _verify(registration_client, token)
    )

    assert sorted(response.status_code for response in responses) == [201, 400]
    assert await user_count(account_db) == 1


async def test_hitting_the_unique_email_at_insert_rolls_back_and_is_unusable(
    registration_client: httpx.AsyncClient,
    registration_app: FastAPI,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    # Another path creates the account between the lookup and the insert: the rival row is
    # written on the request's own connection just before the service's INSERT INTO users,
    # so the real unique constraint fires.
    token = await submitted_token(registration_client, publish, NEW_EMAIL)
    fired: list[bool] = []

    def rival(conn: Connection, _cursor: object, statement: str, *_: object) -> None:
        if fired or not statement.lower().lstrip().startswith("insert into users"):
            return
        fired.append(True)
        conn.execute(
            insert(User.__table__).values(
                id=uuid.uuid4(), email=NEW_EMAIL, name="rival", role="user", is_active=True
            )
        )

    engine = registration_app.state.engine.sync_engine
    event.listen(engine, "before_cursor_execute", rival)
    try:
        response = await _verify(registration_client, token)
    finally:
        event.remove(engine, "before_cursor_execute", rival)

    assert fired == [True]
    _unusable(response)
    assert await user_count(account_db) == 0
    [row] = await registration_rows(account_db)
    assert (row.used_at, row.invalidated_at) == (None, None)


# --- 寄信佇列無法使用時撤回這次送出：排不進佇列時舊連結不復原 -----------------------------


async def test_a_refused_resubmission_leaves_the_older_link_unusable(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    older = await submitted_token(registration_client, publish, NEW_EMAIL)
    publish.error = OperationalError("broker down")
    refused = await registration_client.post(REGISTRATIONS_PATH, json={**BODY, "email": NEW_EMAIL})

    response = await _verify(registration_client, older)

    assert refused.status_code == 503
    _unusable(response)
    assert await user_count(account_db) == 0


# --- 已登入的人點驗證連結：新註冊的帳號取代這一台原本的登入狀態 ---------------------------


async def test_a_new_account_replaces_this_devices_session_only(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-02-S61] A new account replaces this device's session only."""

    account_a = await add_user(account_db, email="a@example.com")
    device_x, device_y = Browser(registration_client), Browser(registration_client)
    assert (await device_x.sign_in("a@example.com")).status_code == 201
    assert (await device_y.sign_in("a@example.com")).status_code == 201
    stale = dict(device_x.cookies)
    token = await submitted_token(registration_client, publish, NEW_EMAIL)

    # No X-CSRF-Token: csrf-protection 已登入時點驗證連結不被 CSRF 擋下.
    response = await device_x.request("POST", VERIFICATIONS_PATH, json={"token": token})

    assert response.status_code == 201
    assert set(set_cookies(response)) == set(SESSION_COOKIES)
    assert all(device_x.cookies[name] != stale[name] for name in (ACCESS_COOKIE, REFRESH_COOKIE))
    assert (await device_x.me()).json()["data"]["user"]["email"] == NEW_EMAIL
    replay = Browser(registration_client)
    replay.cookies = stale
    old = await replay.me()
    assert (old.status_code, old.json()["code"]) == (401, "AUTH_REQUIRED")
    other = await device_y.me()
    assert other.status_code == 200
    assert other.json()["data"]["user"]["email"] == "a@example.com"
    replaced, kept = await sessions_of(account_db, account_a.id)
    assert replaced.revoked_at is not None
    assert replaced.logged_out_at is None
    assert kept.revoked_at is None


@pytest.mark.parametrize("state", ["invalidated", "expired"])
async def test_an_unusable_link_leaves_this_devices_session_alone(
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    state: str,
) -> None:
    account_a = await add_user(account_db, email="a@example.com")
    device_x = Browser(registration_client)
    assert (await device_x.sign_in("a@example.com")).status_code == 201
    before = dict(device_x.cookies)
    token = await submitted_token(registration_client, publish, NEW_EMAIL)
    if state == "invalidated":
        await submitted_token(registration_client, publish, NEW_EMAIL)
    else:
        await _expire_all(account_db)

    response = await device_x.request("POST", VERIFICATIONS_PATH, json={"token": token})

    _unusable(response)
    assert device_x.cookies == before
    assert CSRF_COOKIE in device_x.cookies
    assert (await device_x.me()).status_code == 200
    [session] = await sessions_of(account_db, account_a.id)
    assert session.revoked_at is None


async def test_a_refresh_cookie_that_no_longer_verifies_does_not_block_verification(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    token = await submitted_token(registration_client, publish, NEW_EMAIL)
    browser = Browser(registration_client)
    browser.cookies = {REFRESH_COOKIE: "stale-value", ACCESS_COOKIE: "stale.jwt.value"}

    response = await browser.request("POST", VERIFICATIONS_PATH, json={"token": token})

    assert response.status_code == 201
    assert (await browser.me()).json()["data"]["user"]["email"] == NEW_EMAIL


# --- 註冊不碰任務資料（驗證那一半） ----------------------------------------------------


async def test_a_verification_reads_and_writes_only_account_tables(
    registration_client: httpx.AsyncClient,
    registration_app: FastAPI,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    token = await submitted_token(registration_client, publish, NEW_EMAIL)
    statements: list[str] = []

    def record(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        statements.append(statement.lower())

    engine = registration_app.state.engine.sync_engine
    event.listen(engine, "before_cursor_execute", record)
    try:
        response = await _verify(registration_client, token)
    finally:
        event.remove(engine, "before_cursor_execute", record)

    tables = {t for s in statements for t in re.findall(r"(?:from|into|update|join)\s+(\w+)", s)}
    assert tables <= {
        "users",
        "account_registration_request",
        "account_session",
        "account_refresh_token",
    }
    data = response.json()["data"]
    assert list(data) == ["user"]
    assert sorted(data["user"]) == ["avatarUrl", "email", "id", "name", "role"]
    assert data["user"]["avatarUrl"] is None
