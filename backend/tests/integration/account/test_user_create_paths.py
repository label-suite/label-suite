"""Integration tests for ``createUser`` beyond the sent mail (spec 06-01, task 4.2).

A deployment without mail creates the account and hands the link only to the server's
dedicated log. After a mail went out, a failing commit, a failing audit write or a
concurrent account with the same Email leaves no account, link or record (design D2,
D7). The two error codes carry the approved sentence in both languages. The link's
expiry and the record's time come from the service clock.
"""

import asyncio
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.celery_app import create_celery_app
from app.core.tokens import hash_token
from app.mail import MailService
from app.modules.account.models import AccountPasswordToken, User
from app.modules.account.service import (
    PasswordSetupMailComposer,
    PasswordSetupPolicy,
    UserInvitationService,
)
from tests.factories.accounts import add_user
from tests.support.mail import worker_settings
from tests.support.profile import assert_error
from tests.support.resend import FakeResend
from tests.support.users import USERS_PATH, admin, audit_rows, refused_inserts

pytestmark = pytest.mark.integration

BODY = {"name": "Ann Lin", "email": "ann@example.com", "role": "user"}
NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)
UNSENT = "logger=app.mail.unsent_link"


async def _links(db: AsyncSession) -> list[AccountPasswordToken]:
    result = await db.execute(
        select(AccountPasswordToken).execution_options(populate_existing=True)
    )
    return list(result.scalars())


def _wait_for_a_request(resend: FakeResend) -> bool:
    """Block this worker thread until the provider stand-in has received a request."""
    deadline = time.monotonic() + 5
    while not resend.requests and time.monotonic() < deadline:
        time.sleep(0.01)
    return bool(resend.requests)


async def _accounts(db: AsyncSession) -> int:
    return int((await db.execute(select(func.count()).select_from(User))).scalar_one())


async def test_without_mail_the_account_is_created_and_the_link_only_logged(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, capsys: pytest.CaptureFixture[str]
) -> None:
    """[06-01-S48] No mail service: created, the link only in the server log and usable."""
    browser, _ = await admin(audit_client, audit_db)

    response = await browser.request("POST", USERS_PATH, json=BODY, csrf=True)

    assert response.status_code == 201, response.text
    data = response.json()["data"]
    assert data["setupMail"] == "not_configured"
    assert (data["user"]["passwordSetupPending"], data["user"]["setupMailUnsent"]) == (True, True)
    lines = [line for line in capsys.readouterr().err.splitlines() if UNSENT in line]
    assert len(lines) == 1 and "kind=password_setup" in lines[0]
    value = lines[0].split("#token=", 1)[1].strip()
    assert value not in response.text
    (link,) = await _links(audit_db)
    assert (link.token_hash, link.purpose) == (hash_token(value), "invite")
    checked = await audit_client.post("/api/v1/password-link-checks", json={"token": value})
    assert checked.json()["data"] == {"purpose": "invite"}
    (row,) = await audit_rows(audit_db, link.user_id)
    assert row.payload_summary["details"] == {"delivery": "not_configured"}


@pytest.mark.parametrize("table", ["account_password_token", "audit_events"])
async def test_a_write_failing_after_the_mail_went_out_leaves_nothing(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend, table: str
) -> None:
    browser, _ = await admin(mail_client, audit_db)

    async with refused_inserts(audit_db, table):
        response = await browser.request("POST", USERS_PATH, json=BODY, csrf=True)

    assert_error(response, 500, "INTERNAL_ERROR")
    assert len(resend.requests) == 1
    assert await _accounts(audit_db) == 1
    assert await _links(audit_db) == []
    assert await audit_rows(audit_db) == []


async def test_the_same_email_created_meanwhile_is_a_conflict_and_leaves_nothing(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    browser, _ = await admin(mail_client, audit_db)
    resend.delay_seconds = 0.5
    request = asyncio.create_task(browser.request("POST", USERS_PATH, json=BODY, csrf=True))
    assert await asyncio.to_thread(_wait_for_a_request, resend)
    other = await add_user(audit_db, email="ann@example.com", name="Other")

    response = await request

    assert_error(response, 409, "ACCOUNT_USER_EMAIL_EXISTS")
    assert await _accounts(audit_db) == 2
    assert await _links(audit_db) == []
    assert await audit_rows(audit_db) == []
    assert (await audit_db.get(User, other.id)) is not None


@pytest.mark.parametrize(
    ("language", "failed", "exists"),
    [
        ("zh-TW", "設定密碼信寄送失敗", "Email 已存在"),
        ("en", "Set-password email could not be sent", "Email already exists"),
    ],
)
async def test_both_codes_carry_the_approved_message_in_the_requested_language(
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    resend: FakeResend,
    language: str,
    failed: str,
    exists: str,
) -> None:
    browser, _ = await admin(mail_client, audit_db)
    await add_user(audit_db, email="taken@example.com")
    resend.script(500)
    headers = {"Accept-Language": language}

    not_sent = await browser.request("POST", USERS_PATH, json=BODY, csrf=True, headers=headers)
    taken = await browser.request(
        "POST", USERS_PATH, json={**BODY, "email": "taken@example.com"}, csrf=True, headers=headers
    )

    assert assert_error(not_sent, 503, "ACCOUNT_SETUP_MAIL_FAILED")["message"] == failed
    assert assert_error(taken, 409, "ACCOUNT_USER_EMAIL_EXISTS")["message"] == exists
    assert {not_sent.headers["Content-Language"], taken.headers["Content-Language"]} == {language}


async def test_the_link_expiry_and_record_time_come_from_the_service_clock(
    audit_db: AsyncSession, resend: FakeResend, tmp_path: Path
) -> None:
    actor = await add_user(audit_db, email="admin@example.com", role="super_admin")
    settings = worker_settings(tmp_path, configured=True)
    service = UserInvitationService(
        audit_db,
        mail=MailService(settings, create_celery_app(settings)),
        composer=PasswordSetupMailComposer("https://labels.example.test"),
        policy=PasswordSetupPolicy(),
        clock=lambda: NOW,
    )
    principal = Principal(user_id=actor.id, session_id=actor.id, role="super_admin")

    created = await service.create(principal, "Ann Lin", "ann@example.com", "user")

    assert created.setup_mail == "sent"
    (link,) = await _links(audit_db)
    assert (link.created_at, link.expires_at) == (NOW, NOW + timedelta(hours=24))
    (row,) = await audit_rows(audit_db, created.user.id)
    assert row.occurred_at == NOW
    assert created.user.created_at == NOW
