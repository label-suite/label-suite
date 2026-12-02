"""Integration tests for ``POST /api/v1/email-changes`` (spec ``account-email-change``).

The production app with a mail service configured (``registration_app``): real
authentication, the real permission matrix, real argon2 and the real ``MailService``,
whose publishing ``PublishSpy`` catches. The counts live in the ``FakeLoginFailureStore``
the fixture puts in ``app.state``. Every refusal is checked for what was not written,
not mailed and not counted, as well as for its answer.
"""

from datetime import timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from kombu.exceptions import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tokens import hash_token
from app.modules.account.service.reauth_limit import KEY_PREFIX as REAUTH_PREFIX
from tests.factories.accounts import PLAIN, add_user
from tests.support.browser import Browser
from tests.support.email_change import (
    CHANGES_PATH,
    PROFILE_LOCATION,
    change_rows,
    email_change_mails,
    mailed_token,
    pending_of,
    rewind,
    submit,
)
from tests.support.email_change import resend as resend_change
from tests.support.mail import PublishSpy
from tests.support.profile import assert_error, set_user, signed_in
from tests.support.registration import BODY, REGISTRATIONS_PATH, queued_mails

pytestmark = pytest.mark.integration

EMAIL = "amy@example.com"
NEW = "new@example.com"
WRONG = "Wrong-Horse-7"
_MINUTE = timedelta(seconds=61)
"""Just past the 60-second resend cooldown."""


async def _amy(client: httpx.AsyncClient, db: AsyncSession, **extra: Any) -> tuple[Browser, Any]:
    return await signed_in(client, db, email=EMAIL, **extra)


def _hits(app: FastAPI) -> int:
    return len(app.state.email_change_limit_store.hits)


def _reauth_attempts(app: FastAPI) -> int:
    """Count the current-password attempts; the shared store also holds sign-in attempts."""
    attempts = app.state.reauth_attempt_store.attempts
    return sum(key.startswith(REAUTH_PREFIX) for key in attempts)


# --- 送出新 Email 後寄出驗證信 ------------------------------------------------------------


async def test_01_04_s19_a_new_email_is_pending_and_mailed_to_it_only(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S19] 201 with Location, the full new Email and 60; one hashed row; one mail."""
    browser, user = await _amy(registration_client, account_db)

    response = await submit(browser, "New@Example.com")

    assert response.status_code == 201, response.text
    assert response.headers["location"] == PROFILE_LOCATION
    assert response.json()["data"] == {"email": NEW, "resendAvailableInSeconds": 60}
    mails = email_change_mails(publish)
    assert [m.to for m in mails] == [NEW]
    assert len(queued_mails(publish)) == 1
    token = mailed_token(publish)
    [row] = await change_rows(account_db)
    assert (row.user_id, row.pending_email) == (user.id, NEW)
    assert row.token_hash == hash_token(token)
    assert token not in response.text
    assert row.token_hash not in response.text


async def test_01_04_s133_another_accounts_pending_email_is_not_in_use(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S133] Another account waiting to verify the same Email does not block it."""
    other, _ = await signed_in(registration_client, account_db, email="other@example.com")
    assert (await submit(other, NEW)).status_code == 201
    browser, _ = await _amy(registration_client, account_db)

    response = await submit(browser, NEW)

    assert response.status_code == 201
    assert [m.to for m in email_change_mails(publish)] == [NEW, NEW]
    assert [r.pending_email for r in await change_rows(account_db)] == [NEW, NEW]


async def test_01_04_s134_an_unfinished_registration_is_not_in_use(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S134] An Email that is only an unfinished registration does not block it."""
    signup = await registration_client.post(REGISTRATIONS_PATH, json={**BODY, "email": NEW})
    assert signup.status_code == 202
    browser, _ = await _amy(registration_client, account_db)

    response = await submit(browser, NEW)

    assert response.status_code == 201
    assert email_change_mails(publish)[-1].to == NEW


# --- 新 Email 已被使用時不建立變更 --------------------------------------------------------


@pytest.mark.parametrize(
    ("taken", "state"),
    [("taken@example.com", "active"), ("gone@example.com", "inactive"), ("x@example.com", "anon")],
)
async def test_01_04_s20_an_email_in_use_is_refused_but_counted(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    taken: str,
    state: str,
) -> None:
    """[01-04-S20] Any account's Email, inactive or anonymised too, is 409 and counted."""
    await add_user(
        account_db, email=taken, is_active=state != "inactive", anonymized=state == "anon"
    )
    browser, _ = await _amy(registration_client, account_db)

    response = await submit(browser, taken)

    body = assert_error(response, 409, "ACCOUNT_EMAIL_IN_USE")
    assert body["message"] == "This email is already in use. Try a different one."
    assert await change_rows(account_db) == []
    assert email_change_mails(publish) == []
    assert _hits(registration_app) == 1


async def test_01_04_s84_the_current_email_in_another_case_is_in_use(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    """[01-04-S84] The caller's own Email, in another case, is 409 and counted."""
    browser, _ = await _amy(registration_client, account_db)

    response = await submit(browser, "Amy@Example.com")

    assert_error(response, 409, "ACCOUNT_EMAIL_IN_USE")
    assert await change_rows(account_db) == []
    assert email_change_mails(publish) == []
    assert _hits(registration_app) == 1


async def test_the_in_use_message_follows_accept_language(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db, email="taken@example.com")
    browser, _ = await _amy(registration_client, account_db)

    response = await browser.request(
        "POST",
        CHANGES_PATH,
        json={"newEmail": "taken@example.com", "currentPassword": PLAIN},
        headers={"Accept-Language": "en"},
        csrf=True,
    )

    body = assert_error(response, 409, "ACCOUNT_EMAIL_IN_USE")
    assert body["message"] == "This email is already in use. Try a different one."


# --- 同時只有一筆待驗證的變更 --------------------------------------------------------------


async def test_01_04_s31_s83_a_second_email_replaces_the_first_without_a_cooldown(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S31][01-04-S83] The second Email replaces the first at once; its hash is gone."""
    browser, user = await _amy(registration_client, account_db)
    assert (await submit(browser, "first@example.com")).status_code == 201
    first = hash_token(mailed_token(publish))

    response = await submit(browser, "second@example.com")

    assert response.status_code == 201
    assert response.json()["data"] == {
        "email": "second@example.com",
        "resendAvailableInSeconds": 60,
    }
    [row] = await change_rows(account_db)
    assert (row.user_id, row.pending_email) == (user.id, "second@example.com")
    assert row.token_hash == hash_token(mailed_token(publish))
    assert row.token_hash != first
    assert [m.to for m in email_change_mails(publish)] == [
        "first@example.com",
        "second@example.com",
    ]


# --- 有本地密碼時送出新 Email 先確認現有密碼 ----------------------------------------------


@pytest.mark.parametrize("password", [WRONG, None], ids=["wrong", "missing"])
async def test_01_04_s114_a_wrong_or_missing_current_password_is_400(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    password: str | None,
) -> None:
    """[01-04-S114] Wrong, missing or null: 400; nothing written, mailed or Email-counted."""
    browser, _ = await _amy(registration_client, account_db)

    response = await submit(browser, NEW, password)

    body = assert_error(response, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")
    assert body["message"] == "Current password is incorrect"
    assert await change_rows(account_db) == []
    assert email_change_mails(publish) == []
    assert _hits(registration_app) == 0
    assert _reauth_attempts(registration_app) == 1


async def test_01_04_s114_a_null_current_password_is_400(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S114] ``currentPassword: null`` counts as missing."""
    browser, _ = await _amy(registration_client, account_db)

    response = await submit(browser, NEW, None, currentPassword=None)

    assert_error(response, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")


async def test_01_04_s115_wrong_passwords_count_with_the_password_change(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S115] Six wrong password changes and four wrong Email changes: the next is 429."""
    browser, _ = await _amy(registration_client, account_db)
    for _ in range(6):
        change = await browser.request(
            "PUT",
            "/api/v1/current-password",
            json={"currentPassword": WRONG, "newPassword": "NewPass456"},
            csrf=True,
        )
        assert_error(change, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")
    for _ in range(4):
        assert_error(await submit(browser, NEW, WRONG), 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")

    response = await submit(browser, NEW, PLAIN)

    body = assert_error(response, 429, "ACCOUNT_REAUTH_LIMITED")
    assert body["message"] == "Too many attempts. Try again in 30 minutes."
    assert "retry-after" not in response.headers
    assert await change_rows(account_db) == []
    assert email_change_mails(publish) == []


async def test_01_04_s116_without_a_local_password_the_current_password_is_ignored(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    """[01-04-S116] No local password: ``currentPassword`` is not read and not counted."""
    browser, user = await _amy(registration_client, account_db, google_subject="google-sub-1")
    await set_user(account_db, user.id, hashed_password=None)

    response = await submit(browser, NEW, "whatever")

    assert response.status_code == 201
    assert _reauth_attempts(registration_app) == 0
    assert [m.to for m in email_change_mails(publish)] == [NEW]


async def test_five_wrong_passwords_do_not_use_up_the_email_changes(
    registration_app: FastAPI, registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Five wrong current passwords leave the five Email changes untouched."""
    browser, _ = await _amy(registration_client, account_db)
    for _ in range(5):
        assert_error(await submit(browser, NEW, WRONG), 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")

    response = await submit(browser, NEW)

    assert response.status_code == 201
    assert _hits(registration_app) == 1


# --- 每個帳號每小時送出加重新寄送最多五次 -------------------------------------------------


async def test_01_04_s120_the_sixth_change_in_an_hour_is_refused(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S120] Three submits and two resends, then the sixth: 429, nothing changes."""
    browser, user = await _amy(registration_client, account_db)
    for address in ("one@example.com", "two@example.com", "three@example.com"):
        assert (await submit(browser, address)).status_code == 201
    for _ in range(2):
        await rewind(account_db, user.id, _MINUTE)
        assert (await resend_change(browser)).status_code == 201
    before = await pending_of(account_db, user.id)
    assert before is not None
    held = (before.pending_email, before.token_hash, before.expires_at, before.last_sent_at)

    response = await submit(browser, "six@example.com")

    body = assert_error(response, 429, "ACCOUNT_EMAIL_CHANGE_LIMITED")
    assert body["message"] == "Too many email change requests. Try again in an hour."
    assert "retry-after" not in response.headers
    after = await pending_of(account_db, user.id)
    assert after is not None
    assert (after.pending_email, after.token_hash, after.expires_at, after.last_sent_at) == held
    assert len(email_change_mails(publish)) == 5


async def test_changes_answered_in_use_count_too(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """Five 409 answers in an hour, then a free Email: 429."""
    await add_user(account_db, email="taken@example.com")
    browser, _ = await _amy(registration_client, account_db)
    for _ in range(5):
        assert_error(await submit(browser, "taken@example.com"), 409, "ACCOUNT_EMAIL_IN_USE")

    response = await submit(browser, NEW)

    assert_error(response, 429, "ACCOUNT_EMAIL_CHANGE_LIMITED")
    assert await change_rows(account_db) == []
    assert email_change_mails(publish) == []


async def test_01_04_s122_the_limit_message_follows_accept_language(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S122] With five changes in the hour, the sixth answers in English on request."""
    browser, _ = await _amy(registration_client, account_db)
    for index in range(5):
        assert (await submit(browser, f"a{index}@example.com")).status_code == 201

    response = await browser.request(
        "POST",
        CHANGES_PATH,
        json={"newEmail": NEW, "currentPassword": PLAIN},
        headers={"Accept-Language": "en"},
        csrf=True,
    )

    body = assert_error(response, 429, "ACCOUNT_EMAIL_CHANGE_LIMITED")
    assert body["message"] == "Too many email change requests. Try again in an hour."


async def test_the_limit_is_per_account(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await _amy(registration_client, account_db)
    for index in range(5):
        assert (await submit(browser, f"a{index}@example.com")).status_code == 201
    other, _ = await signed_in(registration_client, account_db, email="other@example.com")

    assert (await submit(other, NEW)).status_code == 201


# --- 寄不出驗證信時不建立變更並可重試 ------------------------------------------------------


async def test_01_04_s29_an_unqueued_mail_leaves_no_pending_change(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    """[01-04-S29] The queue refuses: 503, no row afterwards, the attempt still counted."""
    browser, _ = await _amy(registration_client, account_db)
    publish.error = OperationalError("broker down")

    response = await submit(browser, NEW)

    body = assert_error(response, 503, "ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE")
    assert body["message"] == "The platform is not responding. Please try again later."
    assert await change_rows(account_db) == []
    assert _hits(registration_app) == 1
    publish.error = None
    assert (await submit(browser, NEW)).status_code == 201


async def test_01_04_s29_an_unqueued_mail_puts_the_previous_change_back(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S29] With a pending change, a failed second Email leaves the first as it was."""
    browser, user = await _amy(registration_client, account_db)
    assert (await submit(browser, "first@example.com")).status_code == 201
    first_token = mailed_token(publish)
    before = await pending_of(account_db, user.id)
    assert before is not None
    held = (before.pending_email, before.token_hash, before.expires_at, before.last_sent_at)
    publish.error = OperationalError("broker down")

    response = await submit(browser, "second@example.com")

    assert_error(response, 503, "ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE")
    after = await pending_of(account_db, user.id)
    assert after is not None
    assert (after.pending_email, after.token_hash, after.expires_at, after.last_sent_at) == held
    assert after.token_hash == hash_token(first_token)


async def test_01_04_s29_an_unqueued_resend_keeps_the_previous_link(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S29] A resend whose mail cannot be queued: 503, the previous link stays."""
    browser, user = await _amy(registration_client, account_db)
    assert (await submit(browser, NEW)).status_code == 201
    first_token = mailed_token(publish)
    await rewind(account_db, user.id, _MINUTE)
    before = await pending_of(account_db, user.id)
    assert before is not None
    held = (before.pending_email, before.token_hash, before.expires_at, before.last_sent_at)
    publish.error = OperationalError("broker down")

    response = await resend_change(browser)

    assert_error(response, 503, "ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE")
    after = await pending_of(account_db, user.id)
    assert after is not None
    assert (after.pending_email, after.token_hash, after.expires_at, after.last_sent_at) == held
    assert after.token_hash == hash_token(first_token)
