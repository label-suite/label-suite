"""``RegistrationService.verify`` on the test database with an injected ``now`` (task 4.2).

The service runs with its real repositories, the real ``SessionService`` and the real
``MailService`` (publishing caught by ``PublishSpy``); only ``now`` is chosen by the test,
so nothing sleeps. Spec ``self-registration`` "驗證連結的效期與作廢" ("驗證連結有效期三十分鐘")
and "用驗證連結建立帳號並開始登入狀態" (the transaction), and spec ``login-session`` "被新註冊的
帳號取代不記成登出".
"""

import secrets
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import create_celery_app
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.mail import MailService
from app.modules.account.repository import UserRepository
from app.modules.account.service import (
    LinkUnusableError,
    RegistrationMailComposer,
    RegistrationPolicy,
    RegistrationService,
    SessionService,
    SourceInfo,
)
from tests.factories.accounts import add_user, sessions_of
from tests.support.locked import locked
from tests.support.mail import PublishSpy
from tests.support.registration import (
    BODY,
    PUBLIC_BASE_URL,
    link_token,
    mail_settings,
    queued_mails,
    registration_rows,
    user_count,
)

pytestmark = pytest.mark.integration

T0 = datetime(2026, 11, 29, 8, 0, tzinfo=UTC)
SOURCE = SourceInfo(address="203.0.113.7", user_agent="pytest")
KEYS = TokenKeys.derive(SecretStr(secrets.token_urlsafe(48)))


def _sessions(db: AsyncSession) -> SessionService:
    return SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


def _service(db: AsyncSession, tmp_path: Path) -> RegistrationService:
    settings = mail_settings(tmp_path)
    return RegistrationService(
        db,
        policy=RegistrationPolicy(),
        sessions=_sessions(db),
        composer=RegistrationMailComposer(PUBLIC_BASE_URL),
        mail=MailService(settings, create_celery_app(settings)),
    )


async def _token_at(service: RegistrationService, publish: PublishSpy, email: str) -> str:
    await service.submit(BODY["name"], email, BODY["password"], T0)
    return link_token(queued_mails(publish)[-1])


async def test_a_link_works_until_just_before_thirty_minutes(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    service = _service(account_db, tmp_path)
    token = await _token_at(service, publish, "fresh@example.com")

    issued = await service.verify(token, SOURCE, T0 + timedelta(minutes=30, microseconds=-1), None)

    assert issued.user.email == "fresh@example.com"
    assert await user_count(account_db) == 1


async def test_a_link_is_unusable_from_thirty_minutes_on(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    service = _service(account_db, tmp_path)
    token = await _token_at(service, publish, "fresh@example.com")

    with pytest.raises(LinkUnusableError):
        await service.verify(token, SOURCE, T0 + timedelta(minutes=30), None)

    assert await user_count(account_db) == 0
    [row] = await registration_rows(account_db)
    assert row.used_at is None


async def test_verify_commits_the_account_the_session_and_the_used_link_together(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    service = _service(account_db, tmp_path)
    token = await _token_at(service, publish, "fresh@example.com")
    at = T0 + timedelta(minutes=5)

    issued = await service.verify(token, SOURCE, at, None)
    await account_db.rollback()

    user = await UserRepository(account_db).get_by_email("fresh@example.com")
    assert user is not None and user.id == issued.user.id
    assert (user.name, user.role, user.is_active) == (BODY["name"], "user", True)
    [session] = await sessions_of(account_db, user.id)
    assert (session.id, session.started_at) == (issued.session_id, at)
    [row] = await registration_rows(account_db)
    assert row.used_at == at


async def test_verify_ends_the_replaced_session_without_a_logout(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    signed_in = await add_user(account_db, email="a@example.com")
    previous = await _sessions(account_db).start(await locked(account_db, signed_in), SOURCE, T0)
    await account_db.commit()
    service = _service(account_db, tmp_path)
    token = await _token_at(service, publish, "fresh@example.com")
    at = T0 + timedelta(minutes=5)

    await service.verify(token, SOURCE, at, previous.refresh_token)

    [replaced] = await sessions_of(account_db, signed_in.id)
    assert (replaced.revoked_at, replaced.logged_out_at) == (at, None)


async def test_an_unusable_link_leaves_the_replaced_session_alone(
    account_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    signed_in = await add_user(account_db, email="a@example.com")
    signed_in_id = signed_in.id
    previous = await _sessions(account_db).start(await locked(account_db, signed_in), SOURCE, T0)
    await account_db.commit()
    service = _service(account_db, tmp_path)

    with pytest.raises(LinkUnusableError):
        await service.verify("never-issued", SOURCE, T0, previous.refresh_token)

    [kept] = await sessions_of(account_db, signed_in_id)
    assert kept.revoked_at is None
