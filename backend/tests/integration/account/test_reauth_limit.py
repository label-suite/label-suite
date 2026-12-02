"""Integration tests for the current-password attempt limit (spec ``account-password-change``).

The app's ``reauth_attempt_store`` is the ``FakeLoginFailureStore`` the shared fixture put
there, the same instance as the sign-in failure store; time moves with ``set_fake_now``.
Ten wrong answers in one session, changing the password and starting a Google link
together, refuse that session for thirty minutes, even with the right password; other
sessions, new sign-ins and the sign-in lockout are not affected.
"""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cookies import OIDC_FLOW_COOKIE
from tests.factories.accounts import PLAIN, reload_user
from tests.support.browser import Browser, set_cookies
from tests.support.clock import set_fake_now
from tests.support.google_link import start_link
from tests.support.profile import assert_error, signed_in

pytestmark = pytest.mark.integration

CHANGE_URL = "/api/v1/current-password"
EMAIL = "user@example.com"
NEW = "NewPass456"
WRONG = "Wrong-Horse-7"
T0 = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def frozen_clock() -> Iterator[None]:
    set_fake_now(T0)
    yield
    set_fake_now(T0)


async def _change(browser: Browser, current: str, new: str = NEW, **headers: str) -> httpx.Response:
    body: dict[str, Any] = {"currentPassword": current, "newPassword": new}
    return await browser.request("PUT", CHANGE_URL, json=body, csrf=True, headers=headers)


async def _fail(browser: Browser, times: int) -> None:
    for _ in range(times):
        assert_error(await _change(browser, WRONG), 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")


async def test_ten_wrong_answers_refuse_even_the_right_password(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, user = await signed_in(client, account_db)
    before = (await reload_user(account_db, user.id)).hashed_password
    await _fail(browser, 10)

    response = await _change(browser, PLAIN, **{"Accept-Language": "zh-TW"})

    assert_error(response, 429, "ACCOUNT_REAUTH_LIMITED")
    assert "retry-after" not in response.headers
    assert response.json()["message"] == "嘗試次數過多，請 30 分鐘後再試"
    assert (await reload_user(account_db, user.id)).hashed_password == before
    assert (await Browser(client).sign_in(EMAIL, PLAIN)).status_code == 201


async def test_the_limit_message_follows_the_language(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(client, account_db)
    await _fail(browser, 10)

    response = await _change(browser, PLAIN, **{"Accept-Language": "en"})

    assert_error(response, 429, "ACCOUNT_REAUTH_LIMITED")
    assert response.json()["message"] == "Too many attempts. Try again in 30 minutes."


async def test_01_04_s99_another_device_is_not_limited(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S99] A limited session does not stop another device of the same account."""
    blocked, _ = await signed_in(client, account_db)
    other = Browser(client)
    assert (await other.sign_in(EMAIL)).status_code == 201
    await _fail(blocked, 10)
    assert_error(await _change(blocked, PLAIN), 429, "ACCOUNT_REAUTH_LIMITED")

    assert (await _change(other, PLAIN)).status_code == 204

    assert (await Browser(client).sign_in(EMAIL, NEW)).status_code == 201


async def test_01_04_s100_signing_in_again_starts_a_session_without_the_limit(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S100] After signing out and in again, the new session may change the password."""
    browser, _ = await signed_in(client, account_db)
    await _fail(browser, 10)
    assert_error(await _change(browser, PLAIN), 429, "ACCOUNT_REAUTH_LIMITED")

    assert (await browser.sign_out()).status_code == 204
    assert (await browser.sign_in(EMAIL, PLAIN)).status_code == 201

    assert (await _change(browser, PLAIN)).status_code == 204


async def test_01_04_s101_a_right_answer_resets_the_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S101] Nine wrong, one right: the next wrong one is 400, not 429."""
    browser, _ = await signed_in(client, account_db)
    await _fail(browser, 9)

    assert (await _change(browser, PLAIN)).status_code == 204

    assert_error(
        await _change(browser, WRONG, "Another789"), 400, "ACCOUNT_CURRENT_PASSWORD_INVALID"
    )


async def test_01_04_s102_the_count_starts_again_thirty_minutes_after_the_limit(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S102] Thirty minutes after the tenth error a wrong answer is 400 again."""
    browser, _ = await signed_in(client, account_db)
    await _fail(browser, 10)
    set_fake_now(T0 + timedelta(minutes=29))
    assert_error(await _change(browser, WRONG), 429, "ACCOUNT_REAUTH_LIMITED")

    set_fake_now(T0 + timedelta(minutes=30))

    assert_error(await _change(browser, WRONG), 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")


async def test_01_04_s97_s98_wrong_answers_on_both_steps_add_up_to_the_limit(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S97][01-04-S98] Six wrong changes and four wrong link starts block both."""
    browser, user = await signed_in(google_client, account_db)
    other = Browser(google_client)
    assert (await other.sign_in(EMAIL)).status_code == 201
    await _fail(browser, 6)
    for _ in range(4):
        wrong = await start_link(browser, {"currentPassword": WRONG})
        assert_error(wrong, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")

    changed = await _change(browser, PLAIN)
    started = await start_link(browser)

    assert_error(changed, 429, "ACCOUNT_REAUTH_LIMITED")
    assert_error(started, 429, "ACCOUNT_REAUTH_LIMITED")
    for response in (changed, started):
        assert "retry-after" not in response.headers
    assert OIDC_FLOW_COOKIE not in set_cookies(started)
    assert (await reload_user(account_db, user.id)).google_subject is None
    assert (await start_link(other)).status_code == 200
