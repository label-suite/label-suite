"""Integration tests for what ``createPasswordSetupMail`` refuses (spec 06-01, task 4.3).

An account with a password, a Google-only account (Q2) and an inactive one (Q5) get
``409 ACCOUNT_SETUP_NOT_PENDING`` with no mail; so does one that sets its password
while the mail goes out. After a sent mail, a failing write or audit record leaves the
old link valid, adds no link and no record. The new link's expiry and the old link's
invalidation time come from the service clock.
"""

import asyncio
import time
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.celery_app import create_celery_app
from app.core.passwords import PasswordHasher
from app.mail import MailService
from app.modules.account.models import AccountPasswordToken, User
from app.modules.account.service import (
    PasswordSetupMailComposer,
    PasswordSetupPolicy,
    UserInvitationService,
)
from tests.factories.accounts import PLAIN, add_password_link, add_user
from tests.support.mail import worker_settings
from tests.support.profile import assert_error, set_user
from tests.support.resend import FakeResend
from tests.support.users import admin, audit_rows, refused_inserts, user_path

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)


def _mails(user_id: object) -> str:
    return user_path(user_id, "/password-setup-mails")


async def _links(db: AsyncSession) -> list[AccountPasswordToken]:
    result = await db.execute(
        select(AccountPasswordToken)
        .order_by(AccountPasswordToken.created_at)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def _invitee(db: AsyncSession) -> User:
    user = await add_user(db, email="ann@example.com", name="Ann", plain=None)
    await add_password_link(db, user, purpose="invite")
    return user


@pytest.mark.parametrize(
    "state",
    [{"plain": "Correct-Horse-7"}, {"google_subject": "g-1"}, {"is_active": False}],
    ids=["has-password", "google-only", "inactive"],
)
async def test_an_account_not_waiting_for_a_link_is_refused_without_a_mail(
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    resend: FakeResend,
    state: dict[str, Any],
) -> None:
    browser, _ = await admin(mail_client, audit_db)
    values: dict[str, Any] = {"plain": None, **state}
    target = await add_user(audit_db, email="bee@example.com", **values)

    response = await browser.request("POST", _mails(target.id), json={}, csrf=True)

    assert_error(response, 409, "ACCOUNT_SETUP_NOT_PENDING")
    assert resend.requests == []
    assert await _links(audit_db) == []
    assert await audit_rows(audit_db) == []


@pytest.mark.parametrize(
    ("language", "message"),
    [("zh-TW", "無法重發設定密碼信"), ("en", "The password setup email cannot be resent")],
)
async def test_the_refusal_carries_the_approved_message_in_the_requested_language(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, language: str, message: str
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    bee = await add_user(audit_db, email="bee@example.com")

    response = await browser.request(
        "POST", _mails(bee.id), json={}, csrf=True, headers={"Accept-Language": language}
    )

    assert assert_error(response, 409, "ACCOUNT_SETUP_NOT_PENDING")["message"] == message
    assert response.headers["Content-Language"] == language


@pytest.mark.parametrize("change", ["password", "inactive", "email"])
async def test_an_account_that_changes_while_the_mail_goes_out_gets_no_new_link(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend, change: str
) -> None:
    browser, _ = await admin(mail_client, audit_db)
    ann = await _invitee(audit_db)
    resend.delay_seconds = 0.5
    request = asyncio.create_task(browser.request("POST", _mails(ann.id), json={}, csrf=True))
    assert await asyncio.to_thread(_wait_for_a_request, resend)
    values: dict[str, Any] = {
        "password": {"hashed_password": await PasswordHasher().hash(PLAIN)},
        "inactive": {"is_active": False},
        "email": {"email": "ann.new@example.com"},
    }[change]
    await set_user(audit_db, ann.id, **values)

    response = await request

    assert_error(response, 409, "ACCOUNT_SETUP_NOT_PENDING")
    (link,) = await _links(audit_db)
    assert link.invalidated_at is None
    assert await audit_rows(audit_db) == []


def _wait_for_a_request(resend: FakeResend) -> bool:
    """Block this worker thread until the provider stand-in has received a request."""
    deadline = time.monotonic() + 5
    while not resend.requests and time.monotonic() < deadline:
        time.sleep(0.01)
    return bool(resend.requests)


@pytest.mark.parametrize("table", ["account_password_token", "audit_events"])
async def test_a_write_failing_after_the_mail_went_out_keeps_the_old_link(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend, table: str
) -> None:
    browser, _ = await admin(mail_client, audit_db)
    ann = await _invitee(audit_db)

    async with refused_inserts(audit_db, table):
        response = await browser.request("POST", _mails(ann.id), json={}, csrf=True)

    assert_error(response, 500, "INTERNAL_ERROR")
    assert len(resend.requests) == 1
    (link,) = await _links(audit_db)
    assert link.invalidated_at is None
    assert await audit_rows(audit_db) == []


@pytest.mark.parametrize("body", [{"email": "x@example.com"}, {"name": "Ann"}])
async def test_a_body_with_any_field_is_422_and_sends_nothing(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend, body: dict
) -> None:
    browser, _ = await admin(mail_client, audit_db)
    ann = await _invitee(audit_db)

    response = await browser.request("POST", _mails(ann.id), json=body, csrf=True)

    assert_error(response, 422, "VALIDATION_FAILED")
    assert resend.requests == []


async def test_an_unknown_or_anonymised_account_is_not_found(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    browser, _ = await admin(mail_client, audit_db)
    gone = await add_user(audit_db, email="gone@example.com", plain=None, anonymized=True)

    for target in (gone.id, uuid.uuid4()):
        response = await browser.request("POST", _mails(target), json={}, csrf=True)
        assert_error(response, 404, "NOT_FOUND")
    assert resend.requests == []


async def test_the_new_link_and_the_invalidation_use_the_service_clock(
    audit_db: AsyncSession, resend: FakeResend, tmp_path: Path
) -> None:
    actor = await add_user(audit_db, email="admin@example.com", role="super_admin")
    ann = await _invitee(audit_db)
    settings = worker_settings(tmp_path, configured=True)
    service = UserInvitationService(
        audit_db,
        mail=MailService(settings, create_celery_app(settings)),
        composer=PasswordSetupMailComposer(None),
        policy=PasswordSetupPolicy(),
        clock=lambda: NOW,
    )
    principal = Principal(user_id=actor.id, session_id=actor.id, role="super_admin")

    data = await service.resend(principal, ann.id)

    assert data.setup_mail == "sent"
    links = await _links(audit_db)
    (old,) = [link for link in links if link.invalidated_at is not None]
    (new,) = [link for link in links if link.invalidated_at is None]
    assert old.invalidated_at == NOW
    assert (new.created_at, new.expires_at) == (NOW, NOW + timedelta(hours=24))
    (row,) = await audit_rows(audit_db, ann.id)
    assert row.occurred_at == NOW
