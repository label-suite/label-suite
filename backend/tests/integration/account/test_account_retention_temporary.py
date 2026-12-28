"""Integration tests for the daily purge of the temporary account records (3.3).

Spec ``account-retention``: refresh tokens of ended sessions, expired registration
requests, old password-reset requests and expired pending Email changes, through
``AccountRetentionService`` on the worker's sync session over the migrated test database,
on both tiers. Sign-in and
refresh go through the real endpoints where a scenario needs a usable token.
"""

import json
import secrets
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, create_celery_app, database_of, worker_session
from app.core.config import WorkerSettings
from app.modules.account.models import (
    AccountEmailChangeRequest,
    AccountPasswordResetRequest,
    AccountRefreshToken,
    AccountRegistrationRequest,
    AccountSession,
    User,
)
from app.modules.account.service.retention import (
    AccountRetentionService,
    RetentionOutcome,
    RetentionPolicy,
)
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.email_change import add_pending

pytestmark = pytest.mark.integration

SOURCE = json.dumps({"address": "203.0.113.9", "userAgent": "Probe/1.0"})


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    """The platform's Celery app on the same test database; its pool must end empty."""
    database = make_test_database_settings(tmp_path)
    app = create_celery_app(
        WorkerSettings(
            database_url=database.database_url,
            sqlite_path=database.sqlite_path,
            redis_url="redis://127.0.0.1:1",
            resend_api_key=None,
            mail_from=None,
            resend_api_base_url=None,
            celery_task_always_eager=False,
            log_level="INFO",
        )
    )
    try:
        yield app
        db = database_of(app)
        assert db is not None
        if db.engine is not None:
            assert db.engine.pool.checkedout() == 0  # type: ignore[attr-defined]
    finally:
        db = database_of(app)
        assert db is not None
        db.dispose()


def _run(app: LabelSuiteCelery, purge: str) -> RetentionOutcome:
    with worker_session(app) as db:
        outcome: RetentionOutcome = getattr(AccountRetentionService(db), purge)()
        return outcome


async def _signed_in(client: httpx.AsyncClient, db: AsyncSession, user: User) -> Browser:
    browser = Browser(client)
    assert (await browser.sign_in()).status_code == 201
    return browser


async def _session_ids(db: AsyncSession, user: User) -> list[uuid.UUID]:
    result = await db.execute(
        select(AccountSession.id)
        .where(AccountSession.user_id == user.id)
        .order_by(AccountSession.started_at)
    )
    return list(result.scalars())


async def _tokens(db: AsyncSession, session_id: uuid.UUID) -> int:
    result = await db.execute(
        select(AccountRefreshToken.id).where(AccountRefreshToken.session_id == session_id)
    )
    return len(result.all())


async def _add_session(
    db: AsyncSession, user: User, *, seen_ago: timedelta, revoked_ago: timedelta | None = None
) -> uuid.UUID:
    now = datetime.now(UTC)
    row = AccountSession(
        id=uuid.uuid4(),
        user_id=user.id,
        started_at=now - seen_ago - timedelta(hours=1),
        last_seen_at=now - seen_ago,
        revoked_at=None if revoked_ago is None else now - revoked_ago,
        source_info=SOURCE,
    )
    db.add(row)
    await db.flush()
    for _ in range(3):
        db.add(
            AccountRefreshToken(
                id=uuid.uuid4(),
                session_id=row.id,
                token_hash=secrets.token_hex(32),
                issued_at=row.started_at,
                expires_at=row.last_seen_at + timedelta(days=7),
            )
        )
    await db.commit()
    return row.id


async def _set_last_seen(db: AsyncSession, session_id: uuid.UUID, ago: timedelta) -> None:
    now = datetime.now(UTC)
    await db.execute(
        update(AccountRefreshToken)
        .where(AccountRefreshToken.session_id == session_id)
        .values(expires_at=now - ago + timedelta(days=7))
    )
    await db.execute(
        update(AccountSession)
        .where(AccountSession.id == session_id)
        .values(started_at=now - ago - timedelta(hours=1), last_seen_at=now - ago)
    )
    await db.commit()


# --- 延續憑證在登入狀態結束後清除 -----------------------------------------------------------


async def test_the_tokens_of_a_signed_out_session_go_and_the_session_stays(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    session_id = await _add_session(
        account_db, user, seen_ago=timedelta(hours=2), revoked_ago=timedelta(hours=1)
    )

    outcome = _run(worker, "purge_refresh_tokens")

    assert await _tokens(account_db, session_id) == 0
    assert await _session_ids(account_db, user) == [session_id]
    assert outcome == RetentionOutcome(removed=3, scrubbed=0, batches=1, complete=True)


async def test_tokens_of_a_natural_end_go_only_thirty_days_after_it(
    worker: LabelSuiteCelery, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    browser = await _signed_in(client, account_db, user)
    [recent] = await _session_ids(account_db, user)
    await _set_last_seen(account_db, recent, timedelta(days=36))
    older = await _add_session(account_db, user, seen_ago=timedelta(days=38))
    recent_tokens = await _tokens(account_db, recent)

    _run(worker, "purge_refresh_tokens")

    assert await _tokens(account_db, recent) == recent_tokens > 0
    assert await _tokens(account_db, older) == 0
    refreshed = await browser.refresh()
    assert (refreshed.status_code, refreshed.json()["code"]) == (401, "ACCOUNT_SESSION_EXPIRED")


async def test_a_noticed_expiry_is_still_answered_as_expired_after_the_purge(
    worker: LabelSuiteCelery, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The first tab's renewal ends the session; the purge runs; the second tab renews."""
    user = await add_user(account_db)
    first_tab = await _signed_in(client, account_db, user)
    second_tab = Browser(client)
    second_tab.cookies = dict(first_tab.cookies)
    [session_id] = await _session_ids(account_db, user)
    await _set_last_seen(account_db, session_id, timedelta(days=8))
    noticed = await first_tab.refresh()
    assert noticed.json()["code"] == "ACCOUNT_SESSION_EXPIRED"

    outcome = _run(worker, "purge_refresh_tokens")

    assert outcome.removed == 0
    again = await second_tab.refresh()
    assert (again.status_code, again.json()["code"]) == (401, "ACCOUNT_SESSION_EXPIRED")


async def test_the_tokens_of_a_noticed_expiry_go_thirty_days_after_the_natural_end(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    recent = await _add_session(
        account_db, user, seen_ago=timedelta(days=36), revoked_ago=timedelta(days=1)
    )
    older = await _add_session(
        account_db, user, seen_ago=timedelta(days=38), revoked_ago=timedelta(days=1)
    )

    _run(worker, "purge_refresh_tokens")

    assert await _tokens(account_db, recent) == 3
    assert await _tokens(account_db, older) == 0


async def test_a_signed_out_session_loses_its_long_expired_tokens_in_any_batch_size(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Used tokens that expired before the sign-out go too, even when batches split them."""
    user = await add_user(account_db)
    session_id = await _add_session(
        account_db, user, seen_ago=timedelta(hours=2), revoked_ago=timedelta(hours=1)
    )
    now = datetime.now(UTC)
    for index in range(2):
        account_db.add(
            AccountRefreshToken(
                id=uuid.UUID(int=(1 << 128) - 1 - index),
                session_id=session_id,
                token_hash=secrets.token_hex(32),
                issued_at=now - timedelta(days=20),
                expires_at=now - timedelta(days=13),
                consumed_at=now - timedelta(days=19),
            )
        )
    await account_db.commit()

    with worker_session(worker) as db:
        policy = RetentionPolicy(batch_size=1)
        outcome = AccountRetentionService(db, policy=policy).purge_refresh_tokens()

    assert await _tokens(account_db, session_id) == 0
    assert outcome == RetentionOutcome(removed=5, scrubbed=0, batches=5, complete=True)


async def test_the_tokens_of_an_active_session_stay_used_or_not(
    worker: LabelSuiteCelery, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    browser = await _signed_in(client, account_db, user)
    assert (await browser.refresh()).status_code == 201
    [session_id] = await _session_ids(account_db, user)
    consumed = await account_db.execute(
        select(AccountRefreshToken.consumed_at).where(AccountRefreshToken.session_id == session_id)
    )
    assert sorted(value is None for value in consumed.scalars()) == [False, True]

    outcome = _run(worker, "purge_refresh_tokens")

    assert await _tokens(account_db, session_id) == 2
    assert outcome.removed == 0
    assert (await browser.me()).status_code == 200


async def test_purging_tokens_twice_changes_nothing_the_second_time(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    await _add_session(
        account_db, user, seen_ago=timedelta(hours=2), revoked_ago=timedelta(hours=1)
    )
    _run(worker, "purge_refresh_tokens")

    again = _run(worker, "purge_refresh_tokens")

    assert again == RetentionOutcome(removed=0, scrubbed=0, batches=0, complete=True)


# --- 過期的註冊申請每天清除 ----------------------------------------------------------------


async def _registration(db: AsyncSession, email: str, expires_in: timedelta) -> uuid.UUID:
    now = datetime.now(UTC)
    row = AccountRegistrationRequest(
        id=uuid.uuid4(),
        email=email,
        name="王小明",
        hashed_password=secrets.token_hex(16),
        token_hash=secrets.token_hex(32),
        expires_at=now + expires_in,
        created_at=now + expires_in - timedelta(minutes=30),
    )
    db.add(row)
    await db.commit()
    return row.id


async def _registration_ids(db: AsyncSession) -> set[uuid.UUID]:
    result = await db.execute(select(AccountRegistrationRequest.id))
    return set(result.scalars())


async def test_expired_registration_requests_go_after_their_retention(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    old = await _registration(account_db, "old@example.com", -timedelta(hours=1))
    recent = await _registration(account_db, "recent@example.com", -timedelta(minutes=10))
    open_ = await _registration(account_db, "open@example.com", timedelta(minutes=20))

    outcome = _run(worker, "purge_registration_requests")

    assert await _registration_ids(account_db) == {recent, open_}
    assert old not in await _registration_ids(account_db)
    assert outcome == RetentionOutcome(removed=1, scrubbed=0, batches=1, complete=True)
    assert _run(worker, "purge_registration_requests").removed == 0


# --- 超過一小時的重設密碼申請每天清除 ------------------------------------------------------


async def _reset_request(db: AsyncSession, created_ago: timedelta) -> uuid.UUID:
    row = AccountPasswordResetRequest(
        id=uuid.uuid4(), email="user@example.com", created_at=datetime.now(UTC) - created_ago
    )
    db.add(row)
    await db.commit()
    return row.id


async def test_reset_requests_older_than_an_hour_go(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    await _reset_request(account_db, timedelta(hours=2))
    recent = await _reset_request(account_db, timedelta(minutes=30))

    outcome = _run(worker, "purge_password_reset_requests")

    remaining = await account_db.execute(select(AccountPasswordResetRequest.id))
    assert set(remaining.scalars()) == {recent}
    assert outcome == RetentionOutcome(removed=1, scrubbed=0, batches=1, complete=True)
    assert _run(worker, "purge_password_reset_requests").removed == 0


# --- 過期的 Email 變更申請每天清除 ---------------------------------------------------------

NOW = datetime(2026, 12, 1, 3, 0, tzinfo=UTC)
LINK_TTL = timedelta(minutes=30)


def _at_now() -> datetime:
    return NOW


async def _pending_expiring(db: AsyncSession, index: int, expires_in: timedelta) -> uuid.UUID:
    """Add an account with a pending Email change whose link expires ``expires_in`` after NOW."""
    user = await add_user(db, email=f"user{index}@example.com")
    sent = NOW + expires_in - LINK_TTL
    await add_pending(db, user.id, f"new{index}@example.com", sent_at=sent, lifetime=LINK_TTL)
    return user.id


async def _pending_owners(db: AsyncSession) -> set[uuid.UUID]:
    result = await db.execute(select(AccountEmailChangeRequest.user_id))
    return set(result.scalars())


def _purge_email_changes(
    app: LabelSuiteCelery, policy: RetentionPolicy | None = None
) -> RetentionOutcome:
    with worker_session(app) as db:
        service = AccountRetentionService(db, policy=policy, clock=_at_now)
        return service.purge_email_change_requests()


async def test_pending_email_changes_go_once_their_link_has_expired(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Expired an hour ago and expiring exactly now go; ten minutes to go stays."""
    await _pending_expiring(account_db, 1, -timedelta(hours=1))
    await _pending_expiring(account_db, 2, timedelta(0))
    open_ = await _pending_expiring(account_db, 3, timedelta(minutes=10))

    outcome = _purge_email_changes(worker)

    assert await _pending_owners(account_db) == {open_}
    assert outcome == RetentionOutcome(removed=2, scrubbed=0, batches=1, complete=True)
    assert _purge_email_changes(worker) == RetentionOutcome(
        removed=0, scrubbed=0, batches=0, complete=True
    )


async def test_pending_email_changes_go_in_batches(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Five due rows in batches of two: three committed batches, every row gone."""
    for index in range(5):
        await _pending_expiring(account_db, index, -timedelta(minutes=index + 1))

    outcome = _purge_email_changes(worker, RetentionPolicy(batch_size=2))

    assert await _pending_owners(account_db) == set()
    assert outcome == RetentionOutcome(removed=5, scrubbed=0, batches=3, complete=True)
