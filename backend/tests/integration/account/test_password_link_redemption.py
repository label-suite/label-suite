"""Integration tests for ``POST /api/v1/password-link-redemptions`` (reset-password task 3.1).

Through the production app on the test database (both tiers): spec ``password-reset``
"用連結設定密碼的端點" (all but the rollback scenario, which is in
``test_password_link_service.py``), "重設連結三十分鐘內有效且只能用一次" → "改完密碼後再點
舊連結", "每個帳號同一時間只有一條可用的連結" → "兩個分頁同時送出同一條連結" (the tabs race
through ``asyncio.gather`` on both tiers; the re-request scenarios are in
``test_password_link_flow.py``), "用連結設定成功後受邀者的所有裝置重新登入";
spec ``login-session`` "用一次性連結設定密碼成功後所有裝置重新登入" and the new scenario
of "只有真正的登出才記成登出"; spec ``csrf-protection`` "七個登入相關的寫入端點放行" →
"帶著舊 cookie 檢查與使用一次性連結不被 CSRF 擋下". Invitee links are written by
``tests/factories``. Nothing under ``app`` is replaced; Google is the ``FakeGoogle``
network stand-in.
"""

import asyncio
import uuid
from collections import Counter
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.cookies import ACCESS_COOKIE
from app.core.passwords import PasswordHasher
from app.core.tokens import AccessTokenCodec, TokenKeys
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import (
    PLAIN,
    add_password_link,
    add_user,
    reload_user,
    sessions_of,
)
from tests.support.browser import Browser
from tests.support.google_oidc import FakeGoogle
from tests.support.password_reset import (
    CANDIDATE,
    LINK_REDEMPTIONS_PATH,
    OTHER_CANDIDATE,
    check_link,
    link_by_value,
    redeem_link,
)
from tests.support.profile import turn_off

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
EMAIL = "user@example.com"


def _redeemed(response: httpx.Response, purpose: str = "reset") -> None:
    assert response.status_code == 200, response.text
    envelope = response.json()
    assert (envelope["success"], envelope["data"]) == (True, {"purpose": purpose})
    assert response.headers.get_list("set-cookie") == []
    assert "location" not in response.headers


def _unusable(response: httpx.Response) -> None:
    assert response.status_code == 400, response.text
    assert (response.json()["code"], response.json()["data"]) == ("ACCOUNT_LINK_UNUSABLE", None)
    assert response.headers.get_list("set-cookie") == []


async def _signed_in(client: httpx.AsyncClient, plain: str = PLAIN) -> Browser:
    browser = Browser(client)
    assert (await browser.sign_in(EMAIL, plain)).status_code == 201
    return browser


async def _verifies(db: AsyncSession, user_id: uuid.UUID, plain: str) -> bool:
    user = await reload_user(db, user_id)
    assert user.hashed_password is not None
    return await PasswordHasher().verify(user.hashed_password, plain)


# --- 用連結設定密碼的端點 ---------------------------------------------------------------


async def test_a_successful_set_answers_only_the_purpose_and_changes_the_password(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    version = user.credential_version
    raw = await add_password_link(account_db, user)

    response = await redeem_link(client, raw)

    _redeemed(response)
    for leaked in (EMAIL, "王小明", "hashedPassword", "credentialVersion", "expiresAt", raw):
        assert leaked not in response.text
    assert '"id"' not in response.text
    assert (await Browser(client).sign_in(EMAIL, CANDIDATE)).status_code == 201
    assert (await Browser(client).sign_in(EMAIL, PLAIN)).status_code == 401
    assert (await reload_user(account_db, user.id)).credential_version == version + 1
    assert (await link_by_value(account_db, raw)).used_at is not None


async def test_01_04_s204_a_closed_edit_cell_does_not_stop_a_reset_link(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """[01-04-S204] The edit cell is off: a signed-out reset still sets the password (201 after)."""
    user = await add_user(account_db)
    raw = await add_password_link(account_db, user)
    await turn_off(matrix_db, "user", "account.profile.edit")

    response = await redeem_link(client, raw)

    _redeemed(response)
    assert (await Browser(client).sign_in(EMAIL, CANDIDATE)).status_code == 201


async def test_an_invalidated_link_never_sets_the_password(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-03-S12] An invalidated link never sets the password."""

    user = await add_user(account_db)
    raw = await add_password_link(account_db, user, invalidated=True)

    _unusable(await redeem_link(client, raw))

    assert await _verifies(account_db, user.id, PLAIN)
    assert (await link_by_value(account_db, raw)).used_at is None


async def test_a_link_opened_then_invalidated_is_refused_on_submit(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-03-S12] A link opened then invalidated is refused on submit."""

    user = await add_user(account_db)
    first = await add_password_link(account_db, user)
    assert (await check_link(client, first)).status_code == 200
    (await link_by_value(account_db, first)).invalidated_at = datetime.now(UTC)
    await account_db.commit()
    await add_password_link(account_db, user)

    _unusable(await redeem_link(client, first))

    assert await _verifies(account_db, user.id, PLAIN)


async def test_the_old_link_after_a_change_is_refused_and_the_new_password_stays(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-03-S13][01-03-S14] The old link after a change is refused and the new password stays."""

    user = await add_user(account_db)
    raw = await add_password_link(account_db, user)
    _redeemed(await redeem_link(client, raw))

    _unusable(await check_link(client, raw))
    _unusable(await redeem_link(client, raw, OTHER_CANDIDATE))

    assert (await Browser(client).sign_in(EMAIL, CANDIDATE)).status_code == 201


@pytest.mark.parametrize(
    ("new_value", "code"),
    [("Ab1cde", "string_too_short"), ("abcdefg1", "password_policy"), ("A1" + "a" * 1023, None)],
    ids=["six-characters", "no-upper-case", "1025-characters"],
)
async def test_a_non_compliant_password_is_refused_and_the_link_stays_usable(
    client: httpx.AsyncClient, account_db: AsyncSession, new_value: str, code: str | None
) -> None:
    user = await add_user(account_db)
    raw = await add_password_link(account_db, user)

    response = await redeem_link(client, raw, new_value)

    assert response.status_code == 422, response.text
    assert response.json()["code"] == "VALIDATION_FAILED"
    errors = [e for e in response.json()["errors"] if e["field"] == "password"]
    assert errors
    if code is not None:
        assert errors[0]["code"] == code
    assert (await check_link(client, raw)).status_code == 200
    assert await _verifies(account_db, user.id, PLAIN)


async def test_confirm_password_and_purpose_are_refused_as_unknown_fields(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    raw = await add_password_link(account_db, user)
    body = {"token": raw, "password": CANDIDATE}

    confirm = await client.post(LINK_REDEMPTIONS_PATH, json={**body, "confirmPassword": CANDIDATE})
    purpose = await client.post(LINK_REDEMPTIONS_PATH, json={**body, "purpose": "invite"})

    for response, field in ((confirm, "confirmPassword"), (purpose, "purpose")):
        assert response.status_code == 422, response.text
        errors = {(e["field"], e["code"]) for e in response.json()["errors"]}
        assert (field, "extra_forbidden") in errors
    assert (await check_link(client, raw)).status_code == 200


# --- 每個帳號同一時間只有一條可用的連結 -------------------------------------------------


async def test_two_tabs_redeeming_one_link_at_once_succeed_exactly_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    raw = await add_password_link(account_db, user)

    responses = await asyncio.gather(
        redeem_link(client, raw, CANDIDATE), redeem_link(client, raw, OTHER_CANDIDATE)
    )

    assert Counter(r.status_code for r in responses) == {200: 1, 400: 1}
    winner = CANDIDATE if responses[0].status_code == 200 else OTHER_CANDIDATE
    loser = OTHER_CANDIDATE if winner == CANDIDATE else CANDIDATE
    for response in responses:
        if response.status_code == 400:
            _unusable(response)
    assert await _verifies(account_db, user.id, winner)
    assert not await _verifies(account_db, user.id, loser)


# --- 所有裝置重新登入 -------------------------------------------------------------------


async def test_a_reset_signs_out_every_device_without_recording_a_logout(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S16] A reset signs out every device without recording a logout."""

    user = await add_user(account_db)
    device_a = await _signed_in(client)
    device_b = await _signed_in(client)
    raw = await add_password_link(account_db, user)

    _redeemed(await redeem_link(client, raw))

    for device in (device_a, device_b):
        assert (await device.me()).json()["code"] == "AUTH_REQUIRED"
        assert (await device.refresh()).status_code == 401
    rows = await sessions_of(account_db, user.id)
    assert len(rows) == 2
    assert all(row.revoked_at is not None for row in rows)
    assert all(row.logged_out_at is None for row in rows)


async def test_redeeming_with_the_accounts_own_cookies_sets_none_and_ends_that_session(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    device = await _signed_in(client)
    raw = await add_password_link(account_db, user)

    response = await device.request(
        "POST", LINK_REDEMPTIONS_PATH, json={"token": raw, "password": CANDIDATE}
    )

    _redeemed(response)
    assert (await device.me()).json()["code"] == "AUTH_REQUIRED"


async def test_an_unusable_link_leaves_the_sessions_alone(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    device = await _signed_in(client)
    raw = await add_password_link(account_db, user, invalidated=True)

    _unusable(await redeem_link(client, raw))

    assert (await device.me()).status_code == 200
    assert all(row.revoked_at is None for row in await sessions_of(account_db, user.id))


async def test_an_invitee_signed_in_with_google_is_signed_out_by_the_set(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-03-S43][01-05-S17] An invitee signed in with Google is signed out by the set."""

    user = await add_user(account_db, plain=None, google_subject=google.subject)
    device = Browser(google_client)
    started = await device.request("GET", "/api/v1/google-authorization")
    query = google.remember(started.json()["data"]["authorizationUrl"])
    signed_in = await device.request(
        "POST", "/api/v1/google-sessions", json={"code": "4/test-code", "state": query["state"]}
    )
    assert signed_in.status_code == 201, signed_in.text
    raw = await add_password_link(account_db, user, purpose="invite")

    _redeemed(await redeem_link(google_client, raw), "invite")

    assert (await device.me()).json()["code"] == "AUTH_REQUIRED"
    assert (await device.refresh()).status_code == 401
    assert all(row.logged_out_at is None for row in await sessions_of(account_db, user.id))
    assert (await Browser(google_client).sign_in(EMAIL, CANDIDATE)).status_code == 201


async def test_an_invitee_check_and_set_answer_only_the_invite_purpose(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db, plain=None, name="王小明")
    raw = await add_password_link(account_db, user, purpose="invite")

    checked = await check_link(client, raw)
    redeemed = await redeem_link(client, raw)

    for response in (checked, redeemed):
        assert response.status_code == 200, response.text
        assert response.json()["data"] == {"purpose": "invite"}
        for leaked in (EMAIL, "王小明", "hashedPassword", "credentialVersion", "expiresAt", raw):
            assert leaked not in response.text


# --- CSRF -----------------------------------------------------------------------------


async def test_an_expired_access_cookie_without_a_csrf_header_is_not_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    browser = await _signed_in(client)
    codec = AccessTokenCodec(KEYS.access)
    claims = codec.decode(browser.cookies[ACCESS_COOKIE], now=datetime.now(UTC))
    browser.cookies[ACCESS_COOKIE] = codec.issue(
        user_id=claims.user_id,
        session_id=claims.session_id,
        credential_version=claims.credential_version,
        role=claims.role,
        issued_at=claims.issued_at - timedelta(minutes=30),
        expires_at=datetime.now(UTC) - timedelta(minutes=1),
    )
    raw = await add_password_link(account_db, user)

    checked = await browser.request("POST", "/api/v1/password-link-checks", json={"token": raw})
    redeemed = await browser.request(
        "POST", LINK_REDEMPTIONS_PATH, json={"token": raw, "password": CANDIDATE}
    )

    assert checked.status_code == 200, checked.text
    _redeemed(redeemed)


async def test_the_redemption_accepts_only_json(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    response = await client.post(
        LINK_REDEMPTIONS_PATH,
        content=b"token=abc&password=x",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_FAILED"
