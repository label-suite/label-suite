"""Integration tests for the password-link repositories on both databases (task 2.2).

``PasswordTokenRepository`` and ``PasswordResetRequestRepository`` run on the migrated
test database (SQLite, or PostgreSQL with ``TEST_DATABASE_URL``); neither commits, so
each test commits itself (design D6). Covered: the conditional use succeeds once and has
a row count of 0 for an expired, used or invalidated link; invalidation reaches open
links whatever ``expires_at`` says; the count takes only ``created_at > window_start``
rows of the same normalised Email; the purge deletes only ``created_at <= window_start``
rows (design D2).
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tokens import hash_token, new_opaque_token
from app.modules.account.models import AccountPasswordResetRequest, AccountPasswordToken, User
from app.modules.account.repository import (
    PasswordResetRequestRepository,
    PasswordTokenRepository,
)
from tests.factories.accounts import add_user
from tests.support.locked import locked

pytestmark = pytest.mark.integration

T0 = datetime(2026, 11, 29, 8, 0, tzinfo=UTC)
EMAIL = "owner@example.com"


def _link(
    user: User,
    *,
    expires_at: datetime = T0 + timedelta(minutes=30),
    used_at: datetime | None = None,
    invalidated_at: datetime | None = None,
    purpose: str = "reset",
) -> AccountPasswordToken:
    return AccountPasswordToken(
        id=uuid.uuid4(),
        user_id=user.id,
        purpose=purpose,
        token_hash=hash_token(new_opaque_token()),
        expires_at=expires_at,
        used_at=used_at,
        invalidated_at=invalidated_at,
        created_at=T0,
    )


async def _stored(db: AsyncSession, row: AccountPasswordToken) -> AccountPasswordToken:
    db.add(row)
    await db.commit()
    return row


async def _fresh(db: AsyncSession, link_id: uuid.UUID) -> AccountPasswordToken:
    result = await db.execute(
        select(AccountPasswordToken)
        .where(AccountPasswordToken.id == link_id)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one()


# --- PasswordTokenRepository -----------------------------------------------------------


async def test_add_stages_a_link_that_the_caller_commits(account_db: AsyncSession) -> None:
    user = await add_user(account_db, email=EMAIL)
    row = _link(user)

    PasswordTokenRepository(account_db).add(await locked(account_db, user), row)
    await account_db.commit()

    assert (await _fresh(account_db, row.id)).user_id == user.id


async def test_get_with_user_returns_the_link_and_its_account(account_db: AsyncSession) -> None:
    user = await add_user(account_db, email=EMAIL)
    row = await _stored(account_db, _link(user, purpose="invite"))

    found = await PasswordTokenRepository(account_db).get_with_user(row.token_hash)

    assert found is not None
    link, owner = found
    assert (link.id, link.purpose, owner.id, owner.email) == (row.id, "invite", user.id, EMAIL)


async def test_get_with_user_returns_none_for_an_unknown_hash(account_db: AsyncSession) -> None:
    assert await PasswordTokenRepository(account_db).get_with_user(hash_token("unknown")) is None


async def test_the_conditional_use_succeeds_only_once(account_db: AsyncSession) -> None:
    user = await add_user(account_db, email=EMAIL)
    row = await _stored(account_db, _link(user))
    tokens = PasswordTokenRepository(account_db)
    at = T0 + timedelta(minutes=5)

    account = await locked(account_db, user)
    first = await tokens.use_if_usable(account, row.id, at)
    second = await tokens.use_if_usable(account, row.id, at + timedelta(seconds=1))
    await account_db.commit()

    assert (first, second) == (True, False)
    assert (await _fresh(account_db, row.id)).used_at == at


@pytest.mark.parametrize(
    "state",
    ["expired", "expires_now", "used", "invalidated"],
)
async def test_the_conditional_use_refuses_a_link_that_is_not_usable(
    account_db: AsyncSession, state: str
) -> None:
    user = await add_user(account_db, email=EMAIL)
    now = T0 + timedelta(minutes=10)
    row = await _stored(
        account_db,
        _link(
            user,
            expires_at=now - timedelta(seconds=1)
            if state == "expired"
            else now
            if state == "expires_now"
            else T0 + timedelta(minutes=30),
            used_at=T0 if state == "used" else None,
            invalidated_at=T0 if state == "invalidated" else None,
        ),
    )

    used = await PasswordTokenRepository(account_db).use_if_usable(
        await locked(account_db, user), row.id, now
    )
    await account_db.commit()

    assert used is False
    stored = await _fresh(account_db, row.id)
    assert stored.used_at == (T0 if state == "used" else None)


async def test_invalidation_reaches_open_links_even_when_expired(
    account_db: AsyncSession,
) -> None:
    user = await add_user(account_db, email=EMAIL)
    other = await add_user(account_db, email="other@example.com")
    expired_open = await _stored(account_db, _link(user, expires_at=T0 - timedelta(minutes=1)))
    used = await _stored(account_db, _link(user, used_at=T0))
    invalidated = await _stored(account_db, _link(user, invalidated_at=T0))
    others = await _stored(account_db, _link(other))
    at = T0 + timedelta(minutes=3)

    count = await PasswordTokenRepository(account_db).invalidate_open_for_user(
        await locked(account_db, user), at
    )
    await account_db.commit()

    assert count == 1
    assert (await _fresh(account_db, expired_open.id)).invalidated_at == at
    assert (await _fresh(account_db, used.id)).invalidated_at is None
    assert (await _fresh(account_db, invalidated.id)).invalidated_at == T0
    assert (await _fresh(account_db, others.id)).invalidated_at is None


async def test_invalidation_frees_the_open_link_slot(account_db: AsyncSession) -> None:
    user = await add_user(account_db, email=EMAIL)
    first = await _stored(account_db, _link(user, purpose="invite"))
    tokens = PasswordTokenRepository(account_db)

    account = await locked(account_db, user)
    await tokens.invalidate_open_for_user(account, T0)
    second = _link(user)
    tokens.add(account, second)
    await account_db.commit()

    assert (await _fresh(account_db, first.id)).invalidated_at == T0
    assert (await _fresh(account_db, second.id)).invalidated_at is None


# --- PasswordResetRequestRepository ----------------------------------------------------


def _request(email: str, created_at: datetime) -> AccountPasswordResetRequest:
    return AccountPasswordResetRequest(id=uuid.uuid4(), email=email, created_at=created_at)


async def _requests_stored(db: AsyncSession, *rows: AccountPasswordResetRequest) -> None:
    repository = PasswordResetRequestRepository(db)
    for row in rows:
        repository.add(row)
    await db.commit()


async def _remaining(db: AsyncSession) -> list[tuple[str, datetime]]:
    result = await db.execute(
        select(AccountPasswordResetRequest).order_by(
            AccountPasswordResetRequest.email, AccountPasswordResetRequest.created_at
        )
    )
    return [(r.email, r.created_at) for r in result.scalars()]


async def test_the_count_takes_only_rows_strictly_after_the_window_start(
    account_db: AsyncSession,
) -> None:
    window_start = T0
    await _requests_stored(
        account_db,
        _request(EMAIL, window_start - timedelta(minutes=1)),
        _request(EMAIL, window_start),
        _request(EMAIL, window_start + timedelta(microseconds=1)),
        _request(EMAIL, window_start + timedelta(minutes=30)),
        _request("other@example.com", window_start + timedelta(minutes=30)),
    )

    count = await PasswordResetRequestRepository(account_db).count_since(EMAIL, window_start)

    assert count == 2


async def test_the_count_compares_the_stored_normalised_email_exactly(
    account_db: AsyncSession,
) -> None:
    await _requests_stored(account_db, _request(EMAIL, T0 + timedelta(minutes=1)))

    repository = PasswordResetRequestRepository(account_db)

    assert await repository.count_since(EMAIL, T0) == 1
    assert await repository.count_since("Owner@Example.com", T0) == 0


async def test_the_purge_deletes_rows_up_to_and_including_the_window_start(
    account_db: AsyncSession,
) -> None:
    window_start = T0
    await _requests_stored(
        account_db,
        _request(EMAIL, window_start - timedelta(hours=2)),
        _request("other@example.com", window_start),
        _request(EMAIL, window_start + timedelta(microseconds=1)),
    )

    deleted = await PasswordResetRequestRepository(account_db).purge_before(window_start)
    await account_db.commit()

    assert deleted == 2
    assert await _remaining(account_db) == [(EMAIL, window_start + timedelta(microseconds=1))]
