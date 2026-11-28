"""Integration tests for ``RegistrationRequestRepository`` (self-register task 3.2).

Runs on the migrated test database, SQLite or PostgreSQL by ``TEST_DATABASE_URL``, so
the conditional ``UPDATE`` statements, the count and the partial unique index are
checked on both tiers (system-design §交易邊界與 session 生命週期 雙資料庫). The
repository never commits; each test commits through its own session where it needs the
write to be visible.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tokens import hash_token, new_opaque_token
from app.modules.account.models import AccountRegistrationRequest
from app.modules.account.repository import RegistrationRequestRepository

pytestmark = pytest.mark.integration

T0 = datetime(2026, 11, 29, 8, 0, tzinfo=UTC)
EMAIL = "user@example.com"
STORED_HASH = "$argon2id$stand-in"


def _row(
    *,
    email: str = EMAIL,
    created_at: datetime = T0,
    ttl: timedelta = timedelta(minutes=30),
    used_at: datetime | None = None,
    invalidated_at: datetime | None = None,
) -> AccountRegistrationRequest:
    return AccountRegistrationRequest(
        id=uuid.uuid4(),
        email=email,
        name="王小明",
        hashed_password=STORED_HASH,
        token_hash=hash_token(new_opaque_token()),
        expires_at=created_at + ttl,
        used_at=used_at,
        invalidated_at=invalidated_at,
        created_at=created_at,
    )


async def _store(db: AsyncSession, *rows: AccountRegistrationRequest) -> None:
    repo = RegistrationRequestRepository(db)
    for row in rows:
        repo.add(row)
    await db.commit()


async def _fresh(db: AsyncSession, request_id: uuid.UUID) -> AccountRegistrationRequest | None:
    result = await db.execute(
        select(AccountRegistrationRequest)
        .where(AccountRegistrationRequest.id == request_id)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def test_add_does_not_commit(account_db: AsyncSession) -> None:
    row = _row()

    RegistrationRequestRepository(account_db).add(row)
    await account_db.rollback()

    assert await _fresh(account_db, row.id) is None


async def test_get_by_token_hash_finds_only_the_matching_row(account_db: AsyncSession) -> None:
    row = _row()
    await _store(account_db, row, _row(email="other@example.com"))
    repo = RegistrationRequestRepository(account_db)

    found = await repo.get_by_token_hash(row.token_hash)

    assert found is not None and found.id == row.id
    assert await repo.get_by_token_hash(hash_token("unknown")) is None


async def test_count_since_counts_this_email_strictly_after_the_start(
    account_db: AsyncSession,
) -> None:
    await _store(
        account_db,
        _row(created_at=T0, invalidated_at=T0 + timedelta(minutes=1)),
        _row(created_at=T0 + timedelta(minutes=1), invalidated_at=T0 + timedelta(minutes=2)),
        _row(created_at=T0 + timedelta(minutes=2)),
        _row(email="other@example.com", created_at=T0 + timedelta(minutes=2)),
    )
    repo = RegistrationRequestRepository(account_db)

    assert await repo.count_since(EMAIL, T0 - timedelta(seconds=1)) == 3
    assert await repo.count_since(EMAIL, T0) == 2
    assert await repo.count_since(EMAIL, T0 + timedelta(minutes=2)) == 0
    assert await repo.count_since("nobody@example.com", T0 - timedelta(hours=1)) == 0


async def test_invalidate_open_for_email_ignores_expiry_and_leaves_closed_rows(
    account_db: AsyncSession,
) -> None:
    now = T0 + timedelta(minutes=45)
    expired_open = _row(created_at=T0)
    used = _row(created_at=T0 - timedelta(hours=2), used_at=T0 - timedelta(hours=2))
    other = _row(email="other@example.com")
    await _store(account_db, expired_open, used, other)

    changed = await RegistrationRequestRepository(account_db).invalidate_open_for_email(EMAIL, now)
    await account_db.commit()

    assert changed == 1
    reread = await _fresh(account_db, expired_open.id)
    assert reread is not None and reread.invalidated_at == now
    used_row = await _fresh(account_db, used.id)
    assert used_row is not None and used_row.invalidated_at is None
    other_row = await _fresh(account_db, other.id)
    assert other_row is not None and other_row.invalidated_at is None


async def test_after_invalidating_a_new_open_row_for_the_email_can_be_added(
    account_db: AsyncSession,
) -> None:
    await _store(account_db, _row(created_at=T0))
    repo = RegistrationRequestRepository(account_db)

    await repo.invalidate_open_for_email(EMAIL, T0 + timedelta(minutes=40))
    await _store(account_db, _row(created_at=T0 + timedelta(minutes=40)))

    assert await repo.count_since(EMAIL, T0 - timedelta(seconds=1)) == 2


async def test_a_second_open_row_for_one_email_is_refused(account_db: AsyncSession) -> None:
    await _store(account_db, _row())

    with pytest.raises(IntegrityError):
        await _store(account_db, _row(created_at=T0 + timedelta(minutes=1)))


@pytest.mark.parametrize(
    ("state", "now", "won"),
    [
        ("open", T0 + timedelta(minutes=29, seconds=59), True),
        ("open", T0 + timedelta(minutes=30), False),
        ("used", T0 + timedelta(minutes=1), False),
        ("invalidated", T0 + timedelta(minutes=1), False),
    ],
)
async def test_use_if_usable_wins_only_on_an_open_unexpired_row(
    account_db: AsyncSession, state: str, now: datetime, won: bool
) -> None:
    row = _row(
        used_at=T0 if state == "used" else None,
        invalidated_at=T0 if state == "invalidated" else None,
    )
    await _store(account_db, row)

    result = await RegistrationRequestRepository(account_db).use_if_usable(row.id, now)
    await account_db.commit()

    assert result is won
    reread = await _fresh(account_db, row.id)
    assert reread is not None
    assert (reread.used_at == now) is won


async def test_use_if_usable_wins_once_for_two_calls(account_db: AsyncSession) -> None:
    row = _row()
    await _store(account_db, row)
    repo = RegistrationRequestRepository(account_db)
    now = T0 + timedelta(minutes=1)

    first = await repo.use_if_usable(row.id, now)
    second = await repo.use_if_usable(row.id, now)

    assert (first, second) == (True, False)


async def test_delete_removes_only_that_row(account_db: AsyncSession) -> None:
    gone, kept = _row(), _row(email="other@example.com")
    await _store(account_db, gone, kept)

    await RegistrationRequestRepository(account_db).delete(gone.id)
    await account_db.commit()

    assert await _fresh(account_db, gone.id) is None
    assert await _fresh(account_db, kept.id) is not None


async def test_purge_expired_deletes_rows_that_expired_strictly_before(
    account_db: AsyncSession,
) -> None:
    old = _row(created_at=T0 - timedelta(hours=1), used_at=T0 - timedelta(hours=1))
    edge = _row(created_at=T0 - timedelta(minutes=30), invalidated_at=T0)
    live = _row(created_at=T0)
    await _store(account_db, old, edge, live)

    purged = await RegistrationRequestRepository(account_db).purge_expired(T0)
    await account_db.commit()

    assert purged == 1
    assert await _fresh(account_db, old.id) is None
    assert await _fresh(account_db, edge.id) is not None
    assert await _fresh(account_db, live.id) is not None
