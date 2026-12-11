"""A locked account only reaches the rows it owns (issue #1017, both tiers).

Every repository write that takes a ``LockedAccount`` is bound to that account's rows:
an update or delete keyed by a row id also requires the row to belong to the account
(through the owning session for refresh tokens), and an insert refuses a row that names
another account with ``ForeignRowError``. Each test locks account A and aims the write
at account B's row; B's row stays exactly as it was.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import (
    AccountEmailChangeRequest,
    AccountNotificationPreference,
    AccountPasswordToken,
    AccountRefreshToken,
    AccountSession,
)
from app.modules.account.repository import (
    AccountSessionRepository,
    EmailChangeRequestRepository,
    ForeignRowError,
    NotificationPreferenceRepository,
    PasswordTokenRepository,
    RefreshTokenRepository,
)
from tests.factories.accounts import add_user
from tests.support.locked import locked

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 11, 9, 0, tzinfo=UTC)


async def _session_of(db: AsyncSession, user_id: uuid.UUID) -> AccountSession:
    row = AccountSession(
        id=uuid.uuid4(), user_id=user_id, started_at=NOW, last_seen_at=NOW, source_info=None
    )
    db.add(row)
    await db.commit()
    return row


async def _token_of(db: AsyncSession, session_id: uuid.UUID) -> AccountRefreshToken:
    row = AccountRefreshToken(
        id=uuid.uuid4(),
        session_id=session_id,
        token_hash=uuid.uuid4().hex,
        issued_at=NOW,
        expires_at=NOW + timedelta(days=7),
    )
    db.add(row)
    await db.commit()
    return row


async def _two(db: AsyncSession) -> tuple[uuid.UUID, uuid.UUID]:
    a = await add_user(db, email="a@example.com")
    b = await add_user(db, email="b@example.com")
    return a.id, b.id


async def test_session_writes_with_a_lock_on_a_leave_b_s_session(
    account_db: AsyncSession,
) -> None:
    a, b = await _two(account_db)
    theirs = await _session_of(account_db, b)
    sessions = AccountSessionRepository(account_db)
    account = await locked(account_db, a)

    await sessions.touch(account, theirs.id, NOW + timedelta(hours=1))
    ended = await sessions.revoke(account, theirs.id, NOW, logged_out=False)
    await account_db.commit()

    assert ended is False
    stored = (
        await account_db.execute(
            select(AccountSession.last_seen_at, AccountSession.revoked_at).where(
                AccountSession.id == theirs.id
            )
        )
    ).one()
    assert (stored.last_seen_at, stored.revoked_at) == (NOW, None)


async def test_refresh_token_writes_with_a_lock_on_a_leave_b_s_token(
    account_db: AsyncSession,
) -> None:
    a, b = await _two(account_db)
    token = await _token_of(account_db, (await _session_of(account_db, b)).id)
    tokens = RefreshTokenRepository(account_db)
    account = await locked(account_db, a)

    consumed = await tokens.consume_if_unused(account, token.id, NOW)
    reissued = await tokens.reissue_if_below(account, token.id, 5)
    await account_db.commit()

    assert (consumed, reissued) == (False, False)
    stored = (
        await account_db.execute(
            select(AccountRefreshToken.consumed_at, AccountRefreshToken.reissue_count).where(
                AccountRefreshToken.id == token.id
            )
        )
    ).one()
    assert (stored.consumed_at, stored.reissue_count) == (None, 0)


async def test_inserting_a_row_of_b_with_a_lock_on_a_is_refused(
    account_db: AsyncSession,
) -> None:
    a, b = await _two(account_db)
    b_session = await _session_of(account_db, b)
    account = await locked(account_db, a)
    foreign_session = AccountSession(
        id=uuid.uuid4(), user_id=b, started_at=NOW, last_seen_at=NOW, source_info=None
    )
    foreign_token = AccountRefreshToken(
        id=uuid.uuid4(),
        session_id=b_session.id,
        token_hash=uuid.uuid4().hex,
        issued_at=NOW,
        expires_at=NOW + timedelta(days=7),
    )
    foreign_link = AccountPasswordToken(
        id=uuid.uuid4(),
        user_id=b,
        purpose="reset",
        token_hash=uuid.uuid4().hex,
        expires_at=NOW + timedelta(minutes=30),
        created_at=NOW,
    )
    foreign_change = AccountEmailChangeRequest(
        user_id=b,
        pending_email="new@example.com",
        token_hash=uuid.uuid4().hex,
        expires_at=NOW + timedelta(minutes=30),
        last_sent_at=NOW,
    )
    foreign_switch = AccountNotificationPreference(
        user_id=b, event_key="review_completed", in_app_enabled=False, email_enabled=False
    )

    with pytest.raises(ForeignRowError):
        AccountSessionRepository(account_db).add(account, foreign_session)
    with pytest.raises(ForeignRowError):
        await RefreshTokenRepository(account_db).add(account, foreign_token)
    with pytest.raises(ForeignRowError):
        PasswordTokenRepository(account_db).add(account, foreign_link)
    with pytest.raises(ForeignRowError):
        await EmailChangeRequestRepository(account_db).replace(account, foreign_change)
    with pytest.raises(ForeignRowError):
        await NotificationPreferenceRepository(account_db).replace_for_user(
            account, [foreign_switch]
        )
    await account_db.rollback()

    for model in (AccountPasswordToken, AccountEmailChangeRequest, AccountNotificationPreference):
        count = select(func.count()).select_from(model)
        assert (await account_db.execute(count)).scalar_one() == 0
    sessions = select(func.count()).select_from(AccountSession)
    assert (await account_db.execute(sessions)).scalar_one() == 1
