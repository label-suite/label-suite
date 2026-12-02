"""Integration tests for ``POST /api/v1/registrations`` (self-register task 3.3).

Through the production app on the test database: spec ``self-registration`` "送出註冊的端點",
"送出註冊的欄位驗證" (endpoint layer) and "沒有設定寄信服務時一律拒絕送出", and spec
``csrf-protection`` "帶登入 cookie 送出註冊要帶 CSRF 標頭" and "沒有登入 cookie 送出註冊不驗
CSRF". The two Email paths, the mails, the hourly limit and the queue are in
``test_registration_submit_paths.py``.
"""

import logging
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cookies import ACCESS_COOKIE, CSRF_COOKIE
from app.core.tokens import AccessTokenCodec, TokenKeys, csrf_value_for
from app.mail.unsent_link import UNSENT_LINK_LOGGER_NAME
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_user
from tests.support.mail import PublishSpy
from tests.support.registration import (
    BODY,
    REGISTRATIONS_PATH,
    masked,
    queued_mails,
    registration_rows,
    user_count,
)

pytestmark = pytest.mark.integration


async def _nothing_written(db: AsyncSession, publish: PublishSpy) -> None:
    assert await registration_rows(db) == []
    assert await user_count(db) == 0
    assert publish.calls == []


# --- 送出註冊的端點 --------------------------------------------------------------------


async def test_an_accepted_submission_returns_only_the_normalised_email(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    response = await registration_client.post(
        REGISTRATIONS_PATH, json={**BODY, "email": " User@Example.com "}
    )

    assert response.status_code == 202
    assert "location" not in response.headers
    assert "set-cookie" not in response.headers
    envelope = response.json()
    assert envelope["success"] is True
    assert envelope["code"] == "OK"
    assert envelope["data"] == {"email": "user@example.com"}
    assert await user_count(account_db) == 0
    [row] = await registration_rows(account_db)
    assert (row.email, row.name) == ("user@example.com", "王小明")
    assert row.hashed_password.startswith("$argon2id$")
    assert "Secret123" not in row.hashed_password
    assert len(queued_mails(publish)) == 1


async def test_submitting_twice_creates_no_account(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-02-S17] Submitting twice creates no account."""

    first = await registration_client.post(REGISTRATIONS_PATH, json=BODY)
    second = await registration_client.post(REGISTRATIONS_PATH, json=BODY)

    assert (first.status_code, second.status_code) == (202, 202)
    assert await user_count(account_db) == 0


async def test_the_response_carries_no_internal_data_on_either_path(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    await add_user(account_db, email="taken@example.com")

    responses = [
        await registration_client.post(REGISTRATIONS_PATH, json={**BODY, "email": email})
        for email in ("taken@example.com", "fresh@example.com")
    ]

    rows = await registration_rows(account_db)
    for response in responses:
        envelope = response.json()
        assert set(envelope) == {"success", "code", "message", "data", "timestamp", "traceId"}
        assert list(envelope["data"]) == ["email"]
        for row in rows:
            assert str(row.id) not in response.text
            assert row.id.hex not in response.text
            assert row.token_hash not in response.text
            assert row.hashed_password not in response.text
        assert "mailId" not in response.text


async def test_a_signed_in_caller_submits_like_a_visitor(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    session_id = uuid.uuid4()
    csrf = csrf_value_for(KEYS.csrf, session_id)

    response = await registration_client.post(
        REGISTRATIONS_PATH,
        json=BODY,
        headers={"Cookie": _signed_in_cookie(session_id, csrf), "X-CSRF-Token": csrf},
    )

    assert response.status_code == 202
    assert response.json()["data"] == {"email": "user@example.com"}
    assert await user_count(account_db) == 0


# --- 送出註冊的欄位驗證（端點層） -------------------------------------------------------


async def test_a_password_without_the_composition_is_refused_by_the_backend(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    response = await registration_client.post(
        REGISTRATIONS_PATH, json={**BODY, "password": "abcdefgh"}
    )

    assert response.status_code == 422
    envelope = response.json()
    assert envelope["code"] == "VALIDATION_FAILED"
    assert [(e["field"], e["code"]) for e in envelope["errors"]] == [
        ("password", "password_policy")
    ]
    assert "abcdefgh" not in response.text
    await _nothing_written(account_db, publish)


@pytest.mark.parametrize(
    ("overrides", "field", "code"),
    [
        ({"name": "   "}, "name", "string_too_short"),
        ({"name": "名" * 101}, "name", "string_too_long"),
        ({"email": "a b@example.com"}, "email", "email_shape"),
        ({"email": "A" * 243 + "@example.com"}, "email", "email_too_long"),
    ],
    ids=["blank_name", "name_101", "email_space", "email_255"],
)
async def test_name_and_email_boundaries_are_refused(
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    overrides: dict[str, str],
    field: str,
    code: str,
) -> None:
    response = await registration_client.post(REGISTRATIONS_PATH, json={**BODY, **overrides})

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_FAILED"
    assert [(e["field"], e["code"]) for e in response.json()["errors"]] == [(field, code)]
    await _nothing_written(account_db, publish)


@pytest.mark.parametrize("extra", [{"role": "super_admin"}, {"confirmPassword": "Secret123"}])
async def test_a_role_or_a_confirmation_password_is_refused(
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    extra: dict[str, str],
) -> None:
    response = await registration_client.post(REGISTRATIONS_PATH, json={**BODY, **extra})

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_FAILED"
    assert [e["code"] for e in response.json()["errors"]] == ["extra_forbidden"]
    await _nothing_written(account_db, publish)


async def test_a_form_encoded_body_is_refused(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    response = await registration_client.post(REGISTRATIONS_PATH, data=BODY)

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_FAILED"
    await _nothing_written(account_db, publish)


# --- 沒有設定寄信服務時一律拒絕送出 ----------------------------------------------------


@pytest.fixture
def unsent_links(caplog: pytest.LogCaptureFixture) -> pytest.LogCaptureFixture:
    caplog.set_level(logging.DEBUG, logger=UNSENT_LINK_LOGGER_NAME)
    return caplog


@pytest.mark.parametrize("body", [BODY, {}], ids=["valid", "empty_object"])
async def test_without_mail_every_parseable_submission_gets_409(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    unsent_links: pytest.LogCaptureFixture,
    body: dict[str, str],
) -> None:
    """[01-02-S38] Without mail every parseable submission gets 409."""

    response = await client.post(
        REGISTRATIONS_PATH, json=body, headers={"Accept-Language": "zh-TW"}
    )

    assert response.status_code == 409
    envelope = response.json()
    assert envelope["code"] == "ACCOUNT_REGISTRATION_UNAVAILABLE"
    assert envelope["message"] == "目前不開放自行註冊"
    assert envelope["data"] is None and envelope["errors"] is None
    await _nothing_written(account_db, publish)
    assert [r for r in unsent_links.records if r.name == UNSENT_LINK_LOGGER_NAME] == []


async def test_without_mail_the_409_message_follows_the_language(
    client: httpx.AsyncClient,
) -> None:
    response = await client.post(REGISTRATIONS_PATH, json=BODY, headers={"Accept-Language": "en"})

    assert response.json()["message"] == "Self-registration is closed"


@pytest.mark.parametrize(
    ("content", "status", "code"),
    [
        (b'{"name": 1}', 409, "ACCOUNT_REGISTRATION_UNAVAILABLE"),
        (b'{"name":', 422, "VALIDATION_FAILED"),
    ],
    ids=["parseable", "unparseable"],
)
async def test_without_mail_only_an_unparseable_body_gets_422(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    content: bytes,
    status: int,
    code: str,
) -> None:
    response = await client.post(
        REGISTRATIONS_PATH, content=content, headers={"Content-Type": "application/json"}
    )

    assert response.status_code == status
    assert response.json()["code"] == code
    await _nothing_written(account_db, publish)


# --- csrf-protection ------------------------------------------------------------------

KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))


def _signed_in_cookie(session_id: uuid.UUID, csrf: str) -> str:
    now = datetime.now(UTC)
    access = AccessTokenCodec(KEYS.access).issue(
        user_id=uuid.uuid4(),
        session_id=session_id,
        credential_version=0,
        role="user",
        issued_at=now,
        expires_at=now + timedelta(minutes=15),
    )
    return f"{ACCESS_COOKIE}={access}; {CSRF_COOKIE}={csrf}"


async def test_a_submission_with_a_login_cookie_needs_the_csrf_header(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    session_id = uuid.uuid4()
    cookie = _signed_in_cookie(session_id, csrf_value_for(KEYS.csrf, session_id))

    response = await registration_client.post(
        REGISTRATIONS_PATH, json=BODY, headers={"Cookie": cookie}
    )

    assert response.status_code == 403
    assert response.json()["code"] == "CSRF_FAILED"
    await _nothing_written(account_db, publish)


async def test_a_submission_without_any_cookie_is_not_csrf_checked(
    registration_client: httpx.AsyncClient,
) -> None:
    response = await registration_client.post(REGISTRATIONS_PATH, json=BODY)

    assert response.status_code == 202


# --- 同一個信箱的另一種寫法（spec 01-05 §Email 的識別規則） --------------------------------


async def _submit_like_a_fresh_email(
    http: httpx.AsyncClient, typed: str, stored: str
) -> tuple[httpx.Response, httpx.Response]:
    existing = await http.post(REGISTRATIONS_PATH, json={**BODY, "email": typed})
    fresh = await http.post(REGISTRATIONS_PATH, json={**BODY, "email": "fresh@example.com"})
    assert (existing.status_code, fresh.status_code) == (202, 202)
    assert existing.json()["data"] == {"email": stored}
    assert masked(existing, stored) == masked(fresh, "fresh@example.com")
    return existing, fresh


async def test_a_differently_cased_registered_email_answers_like_a_fresh_one(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-05-S32] A differently cased registered email answers like a fresh one."""

    await add_user(account_db, email="user@example.com")

    await _submit_like_a_fresh_email(registration_client, "User@Example.com", "user@example.com")

    assert await user_count(account_db) == 1
    existing_mail, _ = queued_mails(publish)
    assert existing_mail.to == "user@example.com"
    assert "verify-email" not in existing_mail.text


async def test_another_spelling_of_a_non_ascii_email_counts_as_the_same_address(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-05-S33] Another spelling of a non-ASCII email counts as the same address."""

    await add_user(account_db, email="strasse@example.com")

    await _submit_like_a_fresh_email(
        registration_client, "STRAßE@Ｅxample.com", "strasse@example.com"
    )

    assert await user_count(account_db) == 1
    existing_mail, _ = queued_mails(publish)
    assert existing_mail.to == "strasse@example.com"
    assert "verify-email" not in existing_mail.text


async def test_an_email_that_grows_past_254_characters_when_normalised_is_refused(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-05-S35] An email that grows past 254 characters when normalised is refused."""

    typed = "ß" * 125 + "@x.io"  # 130 characters as typed, 255 once case-folded

    response = await registration_client.post(REGISTRATIONS_PATH, json={**BODY, "email": typed})

    assert response.status_code == 422
    assert [(e["field"], e["code"]) for e in response.json()["errors"]] == [
        ("email", "email_too_long")
    ]
    await _nothing_written(account_db, publish)
