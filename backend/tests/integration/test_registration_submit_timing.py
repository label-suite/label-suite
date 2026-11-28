"""Time-shifted submissions on the test database with an injected ``now`` (task 3.3).

``RegistrationService.submit`` runs with its real repositories, real hasher, real
composer and the real ``MailService`` (publishing caught by ``PublishSpy``); only ``now``
is chosen by the test, so nothing sleeps. Spec ``self-registration`` "同一個 Email 每小時
最多寄五次" ("一小時後恢復寄信", "排不進佇列的那次不計次") and "驗證連結的效期與作廢"
("連結過期後再送出照常寄信"). The last test sends an expired-but-open request through the
real endpoint, to show the partial unique index does not trip on it.
"""

import secrets
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from kombu.exceptions import OperationalError
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import create_celery_app
from app.core.tokens import AccessTokenCodec, TokenKeys, hash_token, new_opaque_token
from app.mail import MailService
from app.modules.account.models import AccountRegistrationRequest
from app.modules.account.service import (
    RegistrationMailComposer,
    RegistrationPolicy,
    RegistrationQueueUnavailableError,
    RegistrationService,
    SessionService,
)
from tests.support.mail import PublishSpy
from tests.support.registration import (
    BODY,
    PUBLIC_BASE_URL,
    REGISTRATIONS_PATH,
    mail_settings,
    queued_mails,
    registration_rows,
)

pytestmark = pytest.mark.integration

T0 = datetime(2026, 11, 29, 8, 0, tzinfo=UTC)
EMAIL = "fresh@example.com"
STORED_HASH = "$argon2id$stand-in"
KEYS = TokenKeys.derive(SecretStr(secrets.token_urlsafe(48)))


def _service(db: AsyncSession, tmp_path: Path) -> RegistrationService:
    settings = mail_settings(tmp_path)
    return RegistrationService(
        db,
        policy=RegistrationPolicy(),
        sessions=SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf),
        composer=RegistrationMailComposer(PUBLIC_BASE_URL),
        mail=MailService(settings, create_celery_app(settings)),
    )


async def _submit_at(service: RegistrationService, at: datetime) -> None:
    await service.submit(BODY["name"], EMAIL, BODY["password"], at)


async def test_sending_resumes_once_an_hour_has_passed_since_the_first(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    service = _service(account_db, tmp_path)
    for minutes in (0, 10, 20, 30, 40):
        await _submit_at(service, T0 + timedelta(minutes=minutes))

    await _submit_at(service, T0 + timedelta(minutes=59, seconds=59))
    blocked_rows, blocked_mails = len(await registration_rows(account_db)), len(publish.calls)
    await _submit_at(service, T0 + timedelta(hours=1))

    assert (blocked_rows, blocked_mails) == (5, 5)
    assert len(publish.calls) == 6
    rows = await registration_rows(account_db)
    assert rows[-1].created_at == T0 + timedelta(hours=1)
    assert rows[-1].invalidated_at is None


async def test_submissions_the_queue_refused_do_not_count(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    service = _service(account_db, tmp_path)
    for minutes in range(4):
        await _submit_at(service, T0 + timedelta(minutes=minutes))
    publish.error = OperationalError("broker down")
    for minutes in range(4, 7):
        with pytest.raises(RegistrationQueueUnavailableError):
            await _submit_at(service, T0 + timedelta(minutes=minutes))
    publish.error = None

    await _submit_at(service, T0 + timedelta(minutes=7))

    rows = await registration_rows(account_db)
    assert [r.created_at for r in rows] == [T0 + timedelta(minutes=m) for m in (0, 1, 2, 3, 7)]
    assert len(publish.calls) == 5


async def test_after_the_link_expired_a_new_submission_is_mailed(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    service = _service(account_db, tmp_path)
    await _submit_at(service, T0)

    await _submit_at(service, T0 + timedelta(minutes=40))

    first, second = await registration_rows(account_db)
    assert first.invalidated_at == T0 + timedelta(minutes=40)
    assert (second.created_at, second.expires_at) == (
        T0 + timedelta(minutes=40),
        T0 + timedelta(minutes=70),
    )
    assert second.invalidated_at is None
    assert len(publish.calls) == 2


async def test_rows_expired_past_the_retention_are_purged_on_the_next_submission(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    service = _service(account_db, tmp_path)
    await _submit_at(service, T0)

    later = T0 + timedelta(minutes=61)
    await service.submit(BODY["name"], "other@example.com", BODY["password"], later)

    assert [r.email for r in await registration_rows(account_db)] == ["other@example.com"]


async def test_the_endpoint_accepts_a_submission_while_an_expired_link_is_still_open(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    now = datetime.now(UTC)
    account_db.add(
        AccountRegistrationRequest(
            email=EMAIL,
            name="王小明",
            hashed_password=STORED_HASH,
            token_hash=hash_token(new_opaque_token()),
            created_at=now - timedelta(minutes=40),
            expires_at=now - timedelta(minutes=10),
        )
    )
    await account_db.commit()

    response = await registration_client.post(REGISTRATIONS_PATH, json={**BODY, "email": EMAIL})

    assert response.status_code == 202
    expired, fresh = await registration_rows(account_db)
    assert expired.invalidated_at is not None
    assert fresh.invalidated_at is None and fresh.used_at is None
    assert [m.to for m in queued_mails(publish)] == [EMAIL]
