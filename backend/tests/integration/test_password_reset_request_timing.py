"""Time-shifted reset requests on the test database with an injected ``now`` (task 2.4).

``PasswordResetService`` runs with its real repositories, the real composer and the real
``MailService`` (publishing caught by ``PublishSpy``); only ``now`` is chosen by the test,
so nothing sleeps. Spec ``password-reset`` "同一個 Email 每小時最多受理五次" → "一小時後
恢復受理", "寄信佇列收不下時回應不變且這次照算" (the count half), and the issuing side of
"重設連結三十分鐘內有效且只能用一次" (``expires_at`` is ``now + 30m``).
"""

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from kombu.exceptions import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import create_celery_app
from app.mail import MailService
from app.modules.account.service import (
    PasswordResetMailComposer,
    PasswordResetPolicy,
    PasswordResetService,
)
from tests.factories.accounts import add_user
from tests.support.mail import PublishSpy
from tests.support.password_reset import reset_links, reset_requests
from tests.support.registration import PUBLIC_BASE_URL, mail_settings

pytestmark = pytest.mark.integration

T0 = datetime(2026, 11, 29, 8, 0, tzinfo=UTC)
OWNER = "owner@example.com"


def _service(db: AsyncSession, tmp_path: Path) -> PasswordResetService:
    settings = mail_settings(tmp_path)
    return PasswordResetService(
        db,
        policy=PasswordResetPolicy(),
        composer=PasswordResetMailComposer(PUBLIC_BASE_URL),
        mail=MailService(settings, create_celery_app(settings)),
    )


async def _request_at(service: PasswordResetService, at: datetime, email: str = OWNER) -> None:
    outcome = await service.request(email, at)
    await service.deliver(outcome.pending)


async def test_requests_resume_once_an_hour_has_passed_since_the_first(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    await add_user(account_db, email=OWNER)
    service = _service(account_db, tmp_path)
    for minutes in (0, 10, 20, 30, 40):
        await _request_at(service, T0 + timedelta(minutes=minutes))

    await _request_at(service, T0 + timedelta(minutes=59, seconds=59))
    blocked = (len(await reset_links(account_db)), len(publish.calls))
    await _request_at(service, T0 + timedelta(hours=1))

    assert blocked == (5, 5)
    assert len(publish.calls) == 6
    links = await reset_links(account_db)
    assert links[-1].created_at == T0 + timedelta(hours=1)
    assert (links[-1].used_at, links[-1].invalidated_at) == (None, None)
    assert all(link.invalidated_at is not None for link in links[:-1])
    assert T0 not in [r.created_at for r in await reset_requests(account_db)]


async def test_a_new_link_expires_thirty_minutes_after_now(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    await add_user(account_db, email=OWNER)

    await _request_at(_service(account_db, tmp_path), T0)

    [link] = await reset_links(account_db)
    assert (link.created_at, link.expires_at) == (T0, T0 + timedelta(minutes=30))


async def test_requests_the_queue_refused_still_count(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    await add_user(account_db, email=OWNER)
    service = _service(account_db, tmp_path)
    publish.error = OperationalError("broker down")
    for minutes in range(5):
        await _request_at(service, T0 + timedelta(minutes=minutes))
    publish.error = None

    await _request_at(service, T0 + timedelta(minutes=5))

    assert len(await reset_requests(account_db)) == 5
    assert len(await reset_links(account_db)) == 5
    assert publish.calls == []


async def test_a_purge_removes_other_emails_rows_older_than_the_window(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    service = _service(account_db, tmp_path)
    await _request_at(service, T0, "nobody@example.com")

    await _request_at(service, T0 + timedelta(hours=1), "other@example.com")

    assert [r.email for r in await reset_requests(account_db)] == ["other@example.com"]
