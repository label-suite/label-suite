"""Integration tests for ``PUT /api/v1/current-password`` (spec ``account-password-change``).

Changing the password keeps this device signed in and ends every other session; setting
a first password works the same way without asking for a current one. Both invalidate
the account's unused one-time password links. A wrong current password never reaches the
sign-in lockout (spec 01-04 Q15). Each ``Browser`` is one device.
"""

from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.factories.accounts import PLAIN, add_password_link, reload_user, sessions_of
from tests.support.browser import Browser
from tests.support.profile import assert_error, set_user, signed_in, turn_off

pytestmark = pytest.mark.integration

CHANGE_URL = "/api/v1/current-password"
LINK_CHECK = "/api/v1/password-link-checks"
EMAIL = "user@example.com"
NEW = "NewPass456"
_LOW_COST_PREFIX = "$argon2id$v=19$m=8,t=1,p=1$"


async def _change(browser: Browser, body: dict[str, Any], *, csrf: bool = True) -> httpx.Response:
    return await browser.request("PUT", CHANGE_URL, json=body, csrf=csrf)


async def _second_device(client: httpx.AsyncClient) -> Browser:
    browser = Browser(client)
    assert (await browser.sign_in(EMAIL)).status_code == 201
    return browser


async def _sign_in_code(client: httpx.AsyncClient, plain: str) -> int:
    return (await Browser(client).sign_in(EMAIL, plain)).status_code


async def test_01_04_s37_01_05_s13_s14_changing_keeps_this_device_and_ends_the_others(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S37][01-05-S13][01-05-S14] This device stays signed in; the others end."""
    device_a, user = await signed_in(client, account_db)
    device_b = await _second_device(client)

    response = await _change(device_a, {"currentPassword": PLAIN, "newPassword": NEW})

    assert response.status_code == 204
    assert response.content == b""
    assert "set-cookie" not in response.headers
    assert (await device_a.me()).status_code == 200
    assert (await device_a.refresh()).status_code == 201
    assert_error(await device_b.me(), 401, "AUTH_REQUIRED")
    assert_error(await device_b.refresh(), 401, "ACCOUNT_SESSION_INVALID")
    assert (await reload_user(account_db, user.id)).credential_version == 0
    sessions = await sessions_of(account_db, user.id)
    assert [s.revoked_at is None for s in sessions] == [True, False]
    assert all(s.logged_out_at is None for s in sessions)
    assert await _sign_in_code(client, PLAIN) == 401
    assert await _sign_in_code(client, NEW) == 201


@pytest.mark.parametrize(
    "body", [{"currentPassword": "Wrong-Horse-7"}, {}, {"currentPassword": None}]
)
async def test_01_04_s38_a_wrong_or_missing_current_password_changes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, body: dict[str, Any]
) -> None:
    """[01-04-S38] A wrong, missing or null current password is 400 and changes nothing."""
    device_a, user = await signed_in(client, account_db)
    device_b = await _second_device(client)
    link = await add_password_link(account_db, user)
    before = (await reload_user(account_db, user.id)).hashed_password

    response = await _change(device_a, {**body, "newPassword": NEW})

    assert_error(response, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")
    assert (await reload_user(account_db, user.id)).hashed_password == before
    assert (await device_a.me()).status_code == 200
    assert (await device_b.me()).status_code == 200
    assert (await device_a.request("POST", LINK_CHECK, json={"token": link})).status_code == 200
    assert await _sign_in_code(client, PLAIN) == 201


async def test_01_04_s39_five_wrong_passwords_answer_the_same_and_never_lock_sign_in(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S39] Five wrong current passwords give one answer; sign-in is not locked."""
    browser, _ = await signed_in(client, account_db)

    answers = [
        (await _change(browser, {"currentPassword": "Wrong-1", "newPassword": NEW})).json()
        for _ in range(5)
    ]

    assert {(a["code"], a["message"]) for a in answers} == {
        ("ACCOUNT_CURRENT_PASSWORD_INVALID", "Current password is incorrect")
    }
    assert await _sign_in_code(client, PLAIN) == 201


async def test_01_04_s39_eleven_wrong_passwords_still_never_lock_sign_in(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S39] The eleventh attempt is the session's 429; sign-in still answers 201."""
    browser, user = await signed_in(client, account_db)
    link = await add_password_link(account_db, user)

    codes = [
        (await _change(browser, {"currentPassword": "Wrong-1", "newPassword": NEW})).json()["code"]
        for _ in range(11)
    ]

    assert codes == ["ACCOUNT_CURRENT_PASSWORD_INVALID"] * 10 + ["ACCOUNT_REAUTH_LIMITED"]
    assert await _sign_in_code(client, PLAIN) == 201
    assert (await browser.request("POST", LINK_CHECK, json={"token": link})).status_code == 200


async def test_01_04_s43_an_account_without_a_password_sets_one_without_the_current(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S43] With no local password a first one is set without a current password."""
    device_a, user = await signed_in(client, account_db, google_subject="google-sub-1")
    device_b = await _second_device(client)
    await set_user(account_db, user.id, hashed_password=None)
    store = app.state.reauth_attempt_store
    before = list(store.attempts)

    response = await _change(device_a, {"newPassword": NEW})

    assert response.status_code == 204
    assert "set-cookie" not in response.headers
    assert store.attempts == before
    profile = (await device_a.request("GET", "/api/v1/current-profile")).json()["data"]
    assert profile["hasPassword"] is True
    assert (await device_a.me()).status_code == 200
    assert_error(await device_b.me(), 401, "AUTH_REQUIRED")
    stored = await reload_user(account_db, user.id)
    assert (stored.credential_version, stored.google_subject) == (0, "google-sub-1")
    assert await _sign_in_code(client, NEW) == 201


async def test_a_current_password_sent_by_an_account_without_one_is_ignored(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, user = await signed_in(client, account_db)
    await set_user(account_db, user.id, hashed_password=None)

    response = await _change(browser, {"currentPassword": "anything", "newPassword": NEW})

    assert response.status_code == 204


async def test_01_04_s85_changing_invalidates_unused_password_links(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S85] After a change, an unused reset link is unusable."""
    browser, user = await signed_in(client, account_db)
    link = await add_password_link(account_db, user)

    response = await _change(browser, {"currentPassword": PLAIN, "newPassword": NEW})

    assert response.status_code == 204
    check = await browser.request("POST", LINK_CHECK, json={"token": link})
    assert_error(check, 400, "ACCOUNT_LINK_UNUSABLE")


async def test_01_04_s86_setting_a_first_password_invalidates_unused_password_links(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S86] After a first password is set, an unused reset link is unusable."""
    browser, user = await signed_in(client, account_db, google_subject="google-sub-1")
    await set_user(account_db, user.id, hashed_password=None)
    link = await add_password_link(account_db, user)

    assert (await _change(browser, {"newPassword": NEW})).status_code == 204

    check = await browser.request("POST", LINK_CHECK, json={"token": link})
    assert_error(check, 400, "ACCOUNT_LINK_UNUSABLE")


@pytest.mark.parametrize(
    ("body", "policy"),
    [
        ({"newPassword": "Abc123"}, False),
        ({"newPassword": "alllowercase1"}, True),
        ({"newPassword": "NoDigitsHere"}, True),
        ({"newPassword": NEW, "confirmPassword": NEW}, False),
        ({"newPassword": "A1" + "a" * 1023}, False),
        ({"currentPassword": "", "newPassword": NEW}, False),
        ({"currentPassword": "x" * 1025, "newPassword": NEW}, False),
        ({"currentPassword": PLAIN}, False),
    ],
)
async def test_01_04_s41_invalid_bodies_are_refused_and_the_password_is_kept(
    client: httpx.AsyncClient, account_db: AsyncSession, body: dict[str, Any], policy: bool
) -> None:
    """[01-04-S41] An invalid new password or an undeclared field is 422; nothing changes."""
    browser, user = await signed_in(client, account_db)
    before = (await reload_user(account_db, user.id)).hashed_password

    response = await _change(browser, {"currentPassword": PLAIN, **body})

    payload = assert_error(response, 422, "VALIDATION_FAILED")
    codes = {error["code"] for error in payload["errors"]}
    assert ("password_policy" in codes) is policy
    assert (await reload_user(account_db, user.id)).hashed_password == before


async def test_a_six_character_new_password_is_refused_on_its_field(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(client, account_db)

    response = await _change(browser, {"currentPassword": PLAIN, "newPassword": "Abc123"})

    payload = assert_error(response, 422, "VALIDATION_FAILED")
    assert {e["field"] for e in payload["errors"]} == {"newPassword"}


async def test_changing_without_a_session_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    response = await client.put(CHANGE_URL, json={"currentPassword": PLAIN, "newPassword": NEW})

    assert_error(response, 401, "AUTH_REQUIRED")


async def test_changing_without_the_csrf_header_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(client, account_db)

    response = await _change(browser, {"currentPassword": PLAIN, "newPassword": NEW}, csrf=False)

    assert_error(response, 403, "CSRF_FAILED")
    assert await _sign_in_code(client, PLAIN) == 201


async def test_changing_with_the_edit_cell_off_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    browser, _ = await signed_in(client, account_db)
    await turn_off(matrix_db, "user", "account.profile.edit")

    response = await _change(browser, {"currentPassword": PLAIN, "newPassword": NEW})

    assert_error(response, 403, "PERMISSION_DENIED")
    assert await _sign_in_code(client, PLAIN) == 201


async def test_hashes_made_in_the_test_process_use_the_low_cost_parameters(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The process-wide harness setting reaches the endpoint, and the account still signs in."""
    device, user = await signed_in(client, account_db)
    seeded = (await reload_user(account_db, user.id)).hashed_password
    assert seeded is not None and seeded.startswith(_LOW_COST_PREFIX)

    response = await _change(device, {"currentPassword": PLAIN, "newPassword": NEW})

    assert response.status_code == 204
    stored = (await reload_user(account_db, user.id)).hashed_password
    assert stored is not None and stored.startswith(_LOW_COST_PREFIX)
    assert await _sign_in_code(client, NEW) == 201
    assert await _sign_in_code(client, "Wrong-Horse-7") == 401
