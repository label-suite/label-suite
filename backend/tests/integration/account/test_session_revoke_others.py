"""``SessionService.revoke_others`` on the test database (system-design §元件清單, D1).

Keeping one session and ending the rest is one conditional ``UPDATE``: it never writes
``logged_out_at``, never touches a session that already ended or another account's, and
does not commit, so the caller's transaction decides.
"""

from datetime import UTC, datetime, timedelta

import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.service import SessionService, SourceInfo
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_user, sessions_of
from tests.support.locked import locked

pytestmark = pytest.mark.integration

T0 = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
SOURCE = SourceInfo(address="203.0.113.7", user_agent="pytest")


def _service(db: AsyncSession) -> SessionService:
    return SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


async def test_01_04_s37_others_are_revoked_and_the_kept_session_stays(
    account_db: AsyncSession,
) -> None:
    """[01-04-S37] Ending the other sessions keeps this one and records no logout."""
    service = _service(account_db)
    user = await add_user(account_db)
    kept = await service.start(await locked(account_db, user), SOURCE, T0)
    second = await service.start(await locked(account_db, user), SOURCE, T0 + timedelta(seconds=1))
    third = await service.start(await locked(account_db, user), SOURCE, T0 + timedelta(seconds=2))
    ended = await service.start(await locked(account_db, user), SOURCE, T0 + timedelta(seconds=3))
    earlier = T0 - timedelta(days=1)
    rows = {row.id: row for row in await sessions_of(account_db, user.id)}
    rows[ended.session_id].revoked_at = earlier
    await account_db.commit()
    at = T0 + timedelta(minutes=5)

    revoked = await service.revoke_others(await locked(account_db, user.id), kept.session_id, at)
    await account_db.commit()

    assert revoked == 2
    after = {row.id: row for row in await sessions_of(account_db, user.id)}
    assert after[kept.session_id].revoked_at is None
    for session_id in (second.session_id, third.session_id):
        assert after[session_id].revoked_at == at
        assert after[session_id].logged_out_at is None
    assert after[ended.session_id].revoked_at == earlier
    assert after[ended.session_id].logged_out_at is None


async def test_another_accounts_active_sessions_are_left_alone(account_db: AsyncSession) -> None:
    service = _service(account_db)
    user = await add_user(account_db)
    other_user = await add_user(account_db, email="other@example.com")
    kept = await service.start(await locked(account_db, user), SOURCE, T0)
    await service.start(await locked(account_db, other_user), SOURCE, T0)
    await account_db.commit()

    assert await service.revoke_others(await locked(account_db, user.id), kept.session_id, T0) == 0
    await account_db.commit()

    [other_row] = await sessions_of(account_db, other_user.id)
    assert other_row.revoked_at is None


async def test_revoke_others_does_not_commit(account_db: AsyncSession) -> None:
    service = _service(account_db)
    user = await add_user(account_db)
    user_id = user.id
    kept = await service.start(await locked(account_db, user), SOURCE, T0)
    other = await service.start(await locked(account_db, user), SOURCE, T0)
    await account_db.commit()

    await service.revoke_others(await locked(account_db, user_id), kept.session_id, T0)
    await account_db.rollback()

    rows = {row.id: row for row in await sessions_of(account_db, user_id)}
    assert rows[other.session_id].revoked_at is None
