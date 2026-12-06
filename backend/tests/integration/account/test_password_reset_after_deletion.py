"""A reset request that resumes after its account was deleted mails nothing (both tiers).

The request looks the Email up, then an administrator deactivates and deletes that
account on another session before the request writes. The request must still answer the
same accepted response, but add no reset link for the deleted account and leave no mail
to queue, so no credential goes to the old address. The pause is a ``UserRepository``
subclass handed to the service's constructor; nothing in ``app`` is patched.

The race exists only on PostgreSQL. On SQLite the request has already written (the purge
of old request rows) before its lookup, so it holds the database write lock: the
deletion waits past the busy timeout and fails with ``ACCOUNT_UPDATE_CONFLICT``, and the
account is still active when the request mails it. Both outcomes are asserted.
"""

import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import SecretStr
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.celery_app import create_celery_app
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.mail import MailService
from app.modules.account.models import AccountPasswordToken, User
from app.modules.account.repository import UserRepository
from app.modules.account.service import (
    AccountUpdateConflictError,
    PasswordResetMailComposer,
    PasswordResetPolicy,
    PasswordResetService,
    SessionService,
    UserAdminService,
    UserDeletionService,
)
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_user
from tests.support.mail import PublishSpy
from tests.support.registration import PUBLIC_BASE_URL, mail_settings

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
NOW = datetime(2026, 12, 7, 3, 0, tzinfo=UTC)
ANN = "ann@example.com"


class PausingUsers(UserRepository):
    """Runs ``pause`` right after the Email lookup."""

    def __init__(self, session: AsyncSession, pause: Callable[[], Awaitable[None]]) -> None:
        super().__init__(session)
        self._pause = pause

    async def get_by_email(self, normalized: str) -> User | None:
        found = await super().get_by_email(normalized)
        await self._pause()
        return found


async def _tokens(db: AsyncSession, user_id: uuid.UUID) -> int:
    query = (
        select(func.count())
        .select_from(AccountPasswordToken)
        .where(AccountPasswordToken.user_id == user_id)
    )
    return int((await db.execute(query)).scalar_one())


async def _delete(
    factory: async_sessionmaker[AsyncSession], principal: Principal, user_id: uuid.UUID
) -> None:
    """Deactivate and delete ``user_id`` on a session of its own."""
    async with factory() as own:
        sessions = SessionService(own, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
        await UserAdminService(own, sessions=sessions, mail_configured=False).set_status(
            principal, user_id, active=False
        )
        await UserDeletionService(own, sessions=sessions).delete(principal, user_id)


async def test_a_reset_request_resumed_after_the_deletion_adds_and_mails_nothing(
    audit_db: AsyncSession, tmp_path: Path, publish: PublishSpy
) -> None:
    admin = await add_user(audit_db, email="admin@example.com", role="super_admin")
    ann_id = (await add_user(audit_db, email=ANN)).id
    principal = Principal(user_id=admin.id, session_id=admin.id, role="super_admin")
    factory = async_sessionmaker(audit_db.bind, expire_on_commit=False)

    postgres = audit_db.bind.dialect.name == "postgresql"
    refused: list[Exception] = []

    async def delete_ann() -> None:
        try:
            await _delete(factory, principal, ann_id)
        except AccountUpdateConflictError as exc:
            refused.append(exc)

    settings = mail_settings(tmp_path)
    async with factory() as db:
        service = PasswordResetService(
            db,
            policy=PasswordResetPolicy(),
            composer=PasswordResetMailComposer(PUBLIC_BASE_URL),
            mail=MailService(settings, create_celery_app(settings)),
            users=PausingUsers(db, delete_ann),
        )
        outcome = await service.request(ANN, NOW)
        await service.deliver(outcome.pending)

    assert outcome.data.model_dump() == {}
    if postgres:
        assert refused == []
        assert outcome.pending is None
        assert await _tokens(audit_db, ann_id) == 0
        assert publish.calls == []
    else:
        assert len(refused) == 1
        stored = await audit_db.execute(select(User).where(User.id == ann_id))
        assert stored.scalar_one().anonymized_at is None
        assert outcome.pending is not None
        assert await _tokens(audit_db, ann_id) == 1
