"""Integration tests for the sign-in lockout through ``POST /api/v1/sessions``.

Spec ``login-lockout`` and the MODIFIED "登入失敗一律同一句且不設憑證" of spec
``account-login`` (login-state-security 2.5). The app is the production assembly with
``FakeLoginFailureStore`` at the Redis boundary (design D5, D6), put there by the
``app`` fixture; time moves through ``tests.support.clock`` instead of sleeping. The
unavailable-store case builds an app whose ``REDIS_URL`` has no server and keeps the
real ``RedisLoginFailureStore``.
"""

import asyncio
import json
import logging
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from app.main import create_app
from tests.conftest import make_test_settings
from tests.factories.accounts import PLAIN, add_user, sessions_of
from tests.support.browser import Browser, set_cookies
from tests.support.clock import fake_utc_now, set_fake_now
from tests.support.google_oidc import FakeGoogle

pytestmark = pytest.mark.integration

SESSIONS = "/api/v1/sessions"
ERROR_KEYS = {"success", "code", "message", "data", "timestamp", "traceId", "errors"}
LOCKED_ZH = "登入嘗試次數過多，請 30 分鐘後再試"
LOCKED_EN = "Too many sign-in attempts. Try again in 30 minutes."
WRONG = "Wrong-Password-1"
T0 = datetime(2026, 11, 30, 8, 0, tzinfo=UTC)
OTHER_ADDRESS = "198.51.100.20"


@pytest.fixture(autouse=True)
def frozen_clock() -> Iterator[None]:
    set_fake_now(T0)
    yield
    set_fake_now(T0)


@pytest.fixture
async def elsewhere(app: FastAPI, client: httpx.AsyncClient) -> AsyncIterator[httpx.AsyncClient]:
    """A second client on the same running app, from another source address."""
    transport = httpx.ASGITransport(app=app, client=(OTHER_ADDRESS, 4321))
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
        yield http


async def _sign_in(
    http: httpx.AsyncClient, email: str, password: str = WRONG, **headers: str
) -> httpx.Response:
    return await http.post(SESSIONS, json={"email": email, "password": password}, headers=headers)


async def _fail(http: httpx.AsyncClient, email: str, times: int) -> None:
    for _ in range(times):
        response = await _sign_in(http, email)
        assert _code(response) == (401, "ACCOUNT_INVALID_CREDENTIALS"), response.text


def _code(response: httpx.Response) -> tuple[int, str]:
    return response.status_code, response.json()["code"]


def _assert_locked(response: httpx.Response) -> dict[str, Any]:
    body: dict[str, Any] = response.json()
    assert _code(response) == (429, "ACCOUNT_LOGIN_LOCKED")
    assert set(body) == ERROR_KEYS
    assert body["success"] is False
    assert body["data"] is None and body["errors"] is None
    assert response.headers.get_list("set-cookie") == []
    assert "retry-after" not in response.headers
    return body


def _masked(response: httpx.Response) -> tuple[int, tuple[tuple[str, str], ...], str]:
    body = response.json()
    body.pop("timestamp")
    body.pop("traceId")
    skip = {"x-correlation-id", "content-length"}
    headers = tuple(sorted((k, v) for k, v in response.headers.items() if k not in skip))
    return response.status_code, headers, json.dumps(body, ensure_ascii=False, sort_keys=True)


def _advance(delta: timedelta) -> None:
    set_fake_now(fake_utc_now() + delta)


# --- 連續十次嘗試後擋住三十分鐘 ------------------------------------------------------------


async def test_ten_failures_in_a_row_lock_the_eleventh(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S45][01-01-S46] Ten failures in a row lock the eleventh."""

    await add_user(account_db)
    await _fail(client, "user@example.com", 10)

    _assert_locked(await _sign_in(client, "user@example.com"))


async def test_failures_spread_over_nine_days_still_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S51] Failures spread over nine days still count."""

    await add_user(account_db)
    for day in range(9):
        if day:
            _advance(timedelta(days=1))
        await _fail(client, "user@example.com", 2 if day == 0 else 1)

    _assert_locked(await _sign_in(client, "user@example.com"))


async def test_a_locked_attempt_does_not_extend_the_thirty_minutes(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db)
    await _fail(client, "user@example.com", 10)

    _advance(timedelta(minutes=29))
    _assert_locked(await _sign_in(client, "user@example.com"))
    _advance(timedelta(minutes=1))

    assert _code(await _sign_in(client, "user@example.com")) == (
        401,
        "ACCOUNT_INVALID_CREDENTIALS",
    )


# --- 被擋住期間正確密碼也擋 -----------------------------------------------------------------


async def test_the_right_password_is_locked_out_too(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S48] The right password is locked out too."""

    user = await add_user(account_db)
    await _fail(client, "user@example.com", 10)

    _assert_locked(await _sign_in(client, "user@example.com", PLAIN))

    assert await sessions_of(account_db, user.id) == []


async def test_a_locked_attempt_sends_no_query(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db)
    await _fail(client, "user@example.com", 10)
    statements: list[str] = []

    def record(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        statements.append(statement)

    engine = app.state.engine.sync_engine
    event.listen(engine, "before_cursor_execute", record)
    try:
        response = await _sign_in(client, "user@example.com", PLAIN)
    finally:
        event.remove(engine, "before_cursor_execute", record)

    _assert_locked(response)
    assert statements == []


async def test_while_locked_a_wrong_password_gets_429_not_401(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db)
    await _fail(client, "user@example.com", 10)
    await _fail(client, "nobody@example.com", 10)

    for email in ("user@example.com", "nobody@example.com"):
        _assert_locked(await _sign_in(client, email))


# --- 登入成功一次就歸零 ---------------------------------------------------------------------


async def test_one_success_resets_the_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S49] One success resets the count."""

    await add_user(account_db)
    await _fail(client, "user@example.com", 9)
    assert (await _sign_in(client, "user@example.com", PLAIN)).status_code == 201
    await _fail(client, "user@example.com", 9)

    assert _code(await _sign_in(client, "user@example.com")) == (
        401,
        "ACCOUNT_INVALID_CREDENTIALS",
    )


async def test_the_right_password_on_the_tenth_attempt_signs_in(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db)
    await _fail(client, "user@example.com", 9)

    response = await _sign_in(client, "user@example.com", PLAIN)

    assert response.status_code == 201
    assert len(set_cookies(response)) == 3
    assert _code(await _sign_in(client, "user@example.com")) == (
        401,
        "ACCOUNT_INVALID_CREDENTIALS",
    )


# --- 擋住的三十分鐘過後從零重算 --------------------------------------------------------------


async def test_after_thirty_minutes_the_count_starts_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S50] After thirty minutes the count starts again."""

    await add_user(account_db)
    await _fail(client, "user@example.com", 10)
    _advance(timedelta(minutes=30))

    await _fail(client, "user@example.com", 1)
    await _fail(client, "user@example.com", 9)

    _assert_locked(await _sign_in(client, "user@example.com"))


# --- 未滿十次的失敗三十天沒再失敗就歸零 ------------------------------------------------------


async def test_nine_failures_expire_after_thirty_quiet_days(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S56] Nine failures expire after thirty quiet days."""

    await add_user(account_db)
    await _fail(client, "user@example.com", 9)
    _advance(timedelta(days=30))

    await _fail(client, "user@example.com", 9)


async def test_a_failure_on_day_twenty_nine_carries_on(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db)
    await _fail(client, "user@example.com", 9)
    _advance(timedelta(days=29))
    await _fail(client, "user@example.com", 1)

    _assert_locked(await _sign_in(client, "user@example.com"))


# --- 每一次 Email 與密碼登入失敗都計次且回應相同 --------------------------------------------


async def test_an_unknown_email_is_counted_and_locked_like_a_registered_one(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S53][01-01-S53] An unknown email is counted and locked like a registered one."""

    await add_user(account_db)
    await _fail(client, "nobody@example.com", 10)
    await _fail(client, "user@example.com", 10)

    unknown = await _sign_in(client, "nobody@example.com")
    registered = await _sign_in(client, "user@example.com")

    _assert_locked(unknown)
    _assert_locked(registered)
    assert _masked(unknown) == _masked(registered)


async def test_accounts_without_a_password_or_inactive_are_locked_alike(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S54] Accounts without a password or inactive are locked alike."""

    await add_user(account_db)
    await add_user(account_db, email="google@example.com", plain=None, google_subject="g-1")
    await add_user(account_db, email="inactive@example.com", is_active=False)
    await add_user(account_db, email="gone@example.com", anonymized=True)
    emails = ["user@example.com", "google@example.com", "inactive@example.com", "gone@example.com"]
    for email in emails:
        await _fail(client, email, 10)

    responses = [await _sign_in(client, email) for email in emails]

    for response in responses:
        _assert_locked(response)
    assert len({_masked(response) for response in responses}) == 1


async def test_an_email_over_254_characters_once_normalised_is_counted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    email = "a" * (255 - len("@example.com")) + "@example.com"

    await _fail(client, email, 10)

    _assert_locked(await _sign_in(client, email))


async def test_two_spellings_of_one_email_share_the_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db)
    await _fail(client, "user@example.com", 5)
    await _fail(client, "USER@Example.com", 5)

    _assert_locked(await _sign_in(client, "user@example.com"))


# --- 被擋住的回應不帶計數資訊 ---------------------------------------------------------------


async def test_the_locked_answer_is_only_the_error_envelope(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    await _fail(client, "user@example.com", 10)

    response = await _sign_in(client, "user@example.com", **{"Accept-Language": "zh-TW"})

    body = _assert_locked(response)
    assert body["message"] == LOCKED_ZH
    assert isinstance(body["timestamp"], str) and isinstance(body["traceId"], str)
    rest = {k: v for k, v in body.items() if k not in {"timestamp", "traceId", "message"}}
    text = json.dumps(rest, ensure_ascii=False)
    for leaked in ("user@example.com", "王小明", str(user.id), "127.0.0.1", "10", "11", "1800"):
        assert leaked not in text, leaked
    for leaked in ("registered", "exists", "註冊", "remaining", "retry"):
        assert leaked not in text.lower()
    for name in response.headers:
        assert "retry" not in name.lower() and "ratelimit" not in name.lower()


async def test_the_locked_answer_follows_the_language(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await _fail(client, "user@example.com", 10)

    response = await _sign_in(client, "user@example.com", **{"Accept-Language": "en"})

    assert _assert_locked(response)["message"] == LOCKED_EN


# --- 次數依來源網路位址分開計算 -------------------------------------------------------------


async def test_another_source_address_is_not_locked(
    client: httpx.AsyncClient, elsewhere: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S55] Another source address is not locked."""

    await add_user(account_db)
    await _fail(client, "user@example.com", 10)

    response = await _sign_in(elsewhere, "user@example.com", PLAIN)

    assert response.status_code == 201
    assert len(set_cookies(response)) == 3
    _assert_locked(await _sign_in(client, "user@example.com"))


# --- Google 登入、延續與欄位驗證失敗不受鎖定影響也不計次 -------------------------------------


async def _google_sign_in(browser: Browser, google: FakeGoogle) -> httpx.Response:
    started = await browser.request("GET", "/api/v1/google-authorization")
    query = google.remember(started.json()["data"]["authorizationUrl"])
    body = {"code": "4/test-code", "state": query["state"]}
    return await browser.request("POST", "/api/v1/google-sessions", json=body)


async def test_google_sign_in_still_works_while_locked(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-05-S52] Google sign-in still works while locked."""

    await add_user(account_db, google_subject=google.subject)
    await _fail(google_client, "user@example.com", 10)
    _assert_locked(await _sign_in(google_client, "user@example.com"))

    response = await _google_sign_in(Browser(google_client), google)

    assert response.status_code == 201
    assert {"__Host-ls_at", "__Host-ls_rt", "__Host-ls_csrf"} <= set(set_cookies(response))


async def test_google_sign_in_does_not_reset_the_password_count(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    await add_user(account_db, google_subject=google.subject)
    await _fail(google_client, "user@example.com", 9)

    assert (await _google_sign_in(Browser(google_client), google)).status_code == 201
    await _fail(google_client, "user@example.com", 1)

    _assert_locked(await _sign_in(google_client, "user@example.com"))


async def test_validation_failures_are_not_counted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db)
    for _ in range(20):
        response = await client.post(SESSIONS, json={"email": "user@example.com"})
        assert _code(response) == (422, "VALIDATION_FAILED")

    assert (await _sign_in(client, "user@example.com", PLAIN)).status_code == 201


async def test_a_validation_failure_while_locked_is_still_422(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await _fail(client, "user@example.com", 10)

    response = await client.post(SESSIONS, json={"email": "user@example.com"})

    assert _code(response) == (422, "VALIDATION_FAILED")


# --- 同時送出多筆不能多試 -------------------------------------------------------------------


async def test_twenty_concurrent_attempts_judge_only_ten(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db)

    responses = await asyncio.gather(*(_sign_in(client, "user@example.com") for _ in range(20)))

    codes = [_code(response) for response in responses]
    assert codes.count((401, "ACCOUNT_INVALID_CREDENTIALS")) == 10
    assert codes.count((429, "ACCOUNT_LOGIN_LOCKED")) == 10


# --- 計數服務無法使用時放行登入 ---------------------------------------------------------------


@pytest.fixture
async def unreachable_store_client(
    tmp_path: Path, migrated_engine: object
) -> AsyncIterator[httpx.AsyncClient]:
    """The production app whose REDIS_URL has no server; the real Redis store is kept."""
    settings = make_test_settings(tmp_path).model_copy(update={"redis_url": "redis://127.0.0.1:1"})
    app = create_app(settings)
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
            yield http


async def test_an_unavailable_store_lets_sign_in_through_and_logs_a_warning(
    unreachable_store_client: httpx.AsyncClient,
    account_db: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    await add_user(account_db)
    await add_user(account_db, email="other@example.com")
    caplog.set_level(logging.WARNING)

    right = await _sign_in(unreachable_store_client, "user@example.com", PLAIN)
    wrong = [await _sign_in(unreachable_store_client, "other@example.com") for _ in range(11)]

    assert right.status_code == 201
    assert all(_code(r) == (401, "ACCOUNT_INVALID_CREDENTIALS") for r in wrong)
    lines = [r.getMessage() for r in caplog.records if "loginLockout=" in r.getMessage()]
    assert len(lines) == 12
    for line in lines:
        assert line.startswith("loginLockout=unavailable step=admit excType=")
        for leaked in ("@example.com", "127.0.0.1", "redis://", "login-lockout:"):
            assert leaked not in line
    assert all(r.levelno == logging.WARNING for r in caplog.records if "loginLockout=" in r.msg)
