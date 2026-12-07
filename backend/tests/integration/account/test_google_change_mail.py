"""Integration tests for the notice of a changed Google account (spec ``google-account-link``).

After the change commits and the response is sent, ``BackgroundTasks`` runs
``GoogleAccountChangeService.notify``, which queues one notice to the account's sign-in
Email through the existing ``send_mail`` task (system-design D6). With no mail service
nothing is queued; when the queue refuses the mail the change stands, one warning
without the recipient is logged and nothing is queued again later. ``PublishSpy``
records what reaches the queue; nothing connects to Redis.
"""

import logging

import httpx
import pytest
from kombu.exceptions import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.service.google_change_mail import format_change_time
from tests.factories.accounts import PLAIN, reload_user
from tests.support.browser import Browser
from tests.support.google_link import (
    NEW_SUB,
    OLD_SUB,
    change,
    changed,
    finish_change,
    google_records,
    google_sign_in,
    linked,
)
from tests.support.google_oidc import FakeGoogle
from tests.support.mail import PublishSpy
from tests.support.profile import assert_error
from tests.support.registration import queued_mails

pytestmark = pytest.mark.integration

AMY = "amy@example.com"
SUBJECT = (
    "你的 Label Suite 帳號已更換連結的 Google 帳號 / "
    "The Google account linked to your Label Suite account was changed"
)


async def _signed_out_everywhere(*devices: Browser) -> None:
    for device in devices:
        assert_error(await device.me(), 401, "AUTH_REQUIRED")


async def test_01_04_s151_a_change_queues_one_notice_to_the_sign_in_email(
    google_mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    google: FakeGoogle,
    publish: PublishSpy,
) -> None:
    """[01-04-S151] One notice to the sign-in Email: subject, time, masked new Email."""
    browser, user = await linked(google_mail_client, audit_db, email=AMY)

    assert (await changed(browser, google)).status_code == 204

    (mail,) = queued_mails(publish)
    (record,) = await google_records(audit_db, user.id)
    at = format_change_time(record.occurred_at)
    assert (mail.to, mail.subject) == (AMY, SUBJECT)
    assert mail.html is not None
    for body in (mail.text, mail.html):
        assert f"{at}（UTC+8）" in body and f"{at} (UTC+8)" in body
        assert "new***@gmail.com" in body
        assert "new.name@gmail.com" not in body
        assert "http" not in body


async def test_01_04_s152_without_a_mail_service_the_change_still_happens(
    google_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    google: FakeGoogle,
    publish: PublishSpy,
) -> None:
    """[01-04-S152] 204, linked to the new account, every device out; nothing queued."""
    device_a, user = await linked(google_client, audit_db)
    device_b = Browser(google_client)
    assert (await device_b.sign_in("user@example.com", PLAIN)).status_code == 201
    old_cookies = dict(device_a.cookies)

    assert (await changed(device_a, google)).status_code == 204

    stale = Browser(google_client)
    stale.cookies = old_cookies
    await _signed_out_everywhere(stale, device_b)
    assert (await reload_user(audit_db, user.id)).google_subject == NEW_SUB
    assert publish.calls == []


async def test_01_04_s153_a_refused_queue_does_not_undo_the_change(
    google_mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    google: FakeGoogle,
    publish: PublishSpy,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """[01-04-S153] 204 anyway; old Google rejected; recorded; never queued again later."""
    device_a, user = await linked(google_mail_client, audit_db, email=AMY)
    device_b = Browser(google_mail_client)
    assert (await device_b.sign_in(AMY, PLAIN)).status_code == 201
    old_cookies = dict(device_a.cookies)
    publish.error = OperationalError("broker down")

    with caplog.at_level(logging.WARNING):
        response = await changed(device_a, google)

    assert response.status_code == 204
    publish.error = None
    stale = Browser(google_mail_client)
    stale.cookies = old_cookies
    await _signed_out_everywhere(stale, device_b)
    google.subject, google.email = OLD_SUB, AMY
    rejected = await google_sign_in(Browser(google_mail_client), google)
    assert_error(rejected, 401, "ACCOUNT_GOOGLE_REJECTED")
    assert [r.action for r in await google_records(audit_db, user.id)] == ["user.google_changed"]
    warnings = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert "kind=google_account_change outcome=queue_unavailable" in warnings
    assert all(AMY not in line for line in caplog.messages)
    assert (await Browser(google_mail_client).sign_in(AMY, PLAIN)).status_code == 201
    assert publish.calls == []


@pytest.mark.parametrize("outcome", ["failed", "same account"])
async def test_a_change_that_does_not_happen_queues_no_notice(
    google_mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    google: FakeGoogle,
    publish: PublishSpy,
    outcome: str,
) -> None:
    browser, _ = await linked(google_mail_client, audit_db)
    _, state = await change(browser, google)
    if outcome == "failed":
        google.fail_exchange = True
    else:
        google.subject = OLD_SUB

    response = await finish_change(browser, state)

    assert response.status_code == (400 if outcome == "failed" else 409)
    assert publish.calls == []
