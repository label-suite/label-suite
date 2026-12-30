"""Integration tests for the daily purge of login session records (login-state-security 3.2).

Spec ``account-retention`` through ``AccountRetentionService.purge_login_sessions`` on the
worker's sync session (``worker_session``) over the migrated test database, on both
tiers. The service is built directly with an injected clock and policy, and handed a reference
checker (design D9, D10); nothing is patched. Rows are written through the async
``account_db`` session the HTTP app shares, so the S43 refusal goes through the real
endpoints. Every test disposes of the worker engine and checks no connection is left
checked out.
"""

import json
import secrets
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, create_celery_app, database_of, worker_session
from app.core.clock import Clock, MonotonicClock
from app.core.config import WorkerSettings
from app.modules.account.models import AccountRefreshToken, AccountSession, User
from app.modules.account.service.retention import (
    AccountRetentionService,
    RetentionOutcome,
    RetentionPolicy,
)
from app.modules.account.service.session_references import SessionReferenceChecker
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.retention import (
    FailingReferences,
    ReferencedSessions,
    SteppingClock,
    SteppingTimer,
)

pytestmark = pytest.mark.integration

NOW = datetime(2026, 11, 30, 3, 0, tzinfo=UTC)
SOURCE = json.dumps({"address": "203.0.113.9", "userAgent": "Probe/1.0"})
_FIELDS = ("user_id", "started_at", "last_seen_at", "revoked_at", "logged_out_at", "source_info")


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


def _purge(
    app: LabelSuiteCelery,
    *,
    clock: Clock = lambda: NOW,
    timer: MonotonicClock = lambda: 0.0,
    policy: RetentionPolicy | None = None,
    references: SessionReferenceChecker | None = None,
) -> RetentionOutcome:
    with worker_session(app) as db:
        service = AccountRetentionService(db, policy=policy, clock=clock, timer=timer)
        return service.purge_login_sessions(references or ReferencedSessions([]))


async def _session(
    db: AsyncSession,
    user: User,
    *,
    ended: datetime | None = None,
    started: datetime | None = None,
    seen: datetime | None = None,
    logged_out: bool = False,
    tokens: int = 1,
) -> uuid.UUID:
    """Add a session; ``ended`` makes it revoked then, started and last seen a day before."""
    start = started or (ended - timedelta(days=1) if ended else NOW - timedelta(days=1))
    row = AccountSession(
        id=uuid.uuid4(),
        user_id=user.id,
        started_at=start,
        last_seen_at=seen or start,
        revoked_at=ended,
        logged_out_at=ended if logged_out else None,
        source_info=SOURCE,
    )
    db.add(row)
    await db.flush()
    for _ in range(tokens):
        db.add(
            AccountRefreshToken(
                id=uuid.uuid4(),
                session_id=row.id,
                token_hash=secrets.token_hex(32),
                issued_at=start,
                expires_at=start + timedelta(days=7),
            )
        )
    await db.commit()
    return row.id


async def _row(db: AsyncSession, session_id: uuid.UUID) -> dict[str, Any] | None:
    result = await db.execute(
        select(AccountSession)
        .where(AccountSession.id == session_id)
        .execution_options(populate_existing=True)
    )
    row = result.scalar_one_or_none()
    return None if row is None else {name: getattr(row, name) for name in _FIELDS}


async def _token_count(db: AsyncSession, session_id: uuid.UUID) -> int:
    result = await db.execute(
        select(AccountRefreshToken.id).where(AccountRefreshToken.session_id == session_id)
    )
    return len(result.all())


def _months_ago(months: int, days: int = 0) -> datetime:
    year, month = divmod(NOW.year * 12 + NOW.month - 1 - months, 12)
    return NOW.replace(year=year, month=month + 1) - timedelta(days=days)


# --- 結束未滿十三個月的登入狀態紀錄不清除 --------------------------------------------------


async def test_a_session_ended_eleven_months_ago_is_left_alone(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """[01-05-S39] A session ended eleven months ago is left alone."""

    user = await add_user(account_db)
    session_id = await _session(account_db, user, ended=_months_ago(11), logged_out=True)
    before = await _row(account_db, session_id)

    outcome = _purge(worker)

    assert await _row(account_db, session_id) == before
    assert outcome == RetentionOutcome(removed=0, scrubbed=0, batches=0, complete=True)


async def test_twelve_months_and_fifteen_days_is_still_kept(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    session_id = await _session(account_db, user, ended=_months_ago(12, days=15))
    before = await _row(account_db, session_id)

    _purge(worker)

    assert await _row(account_db, session_id) == before


async def test_an_active_session_and_its_tokens_are_kept(
    worker: LabelSuiteCelery, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db)
    browser = Browser(client)
    assert (await browser.sign_in()).status_code == 201
    [row] = (await account_db.execute(select(AccountSession.id))).scalars().all()
    tokens = await _token_count(account_db, row)

    _purge(worker, clock=lambda: datetime.now(UTC))

    assert await _row(account_db, row) is not None
    assert await _token_count(account_db, row) == tokens
    assert (await browser.me()).status_code == 200


# --- 結束滿十三個月且沒被引用的紀錄整筆清除 ------------------------------------------------


async def test_a_session_ended_thirteen_months_ago_is_deleted_with_its_tokens(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """[01-05-S40] A session ended thirteen months ago is deleted with its tokens."""

    user = await add_user(account_db)
    old = await _session(account_db, user, ended=_months_ago(13, days=1), tokens=3)
    recent = await _session(account_db, user, ended=_months_ago(2))

    outcome = _purge(worker)

    assert await _row(account_db, old) is None
    assert await _token_count(account_db, old) == 0
    assert await _row(account_db, recent) is not None
    assert await account_db.get(User, user.id, populate_existing=True) is not None
    assert outcome == RetentionOutcome(removed=1, scrubbed=0, batches=1, complete=True)


# --- 結束滿十三個月但仍被引用的紀錄只清登入來源資訊 ----------------------------------------


async def test_a_referenced_session_only_loses_its_source_information(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """[01-05-S41] A referenced session only loses its source information."""

    user = await add_user(account_db)
    kept = await _session(account_db, user, ended=_months_ago(14), logged_out=True)
    gone = await _session(account_db, user, ended=_months_ago(14))
    before = await _row(account_db, kept)
    assert before is not None

    outcome = _purge(worker, references=ReferencedSessions([kept]))

    after = await _row(account_db, kept)
    assert after == {**before, "source_info": None}
    assert await _row(account_db, gone) is None
    assert outcome == RetentionOutcome(removed=1, scrubbed=1, batches=1, complete=True)


async def test_a_scrubbed_session_keeps_the_times_its_duration_needs(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    # 01-05-S42, data side only: the duration display itself is verified by #1351.
    user = await add_user(account_db)
    session_id = await _session(account_db, user, ended=_months_ago(14), logged_out=True)
    before = await _row(account_db, session_id)
    assert before is not None

    _purge(worker, references=ReferencedSessions([session_id]))

    after = await _row(account_db, session_id)
    assert after is not None
    assert (after["started_at"], after["logged_out_at"]) == (
        before["started_at"],
        before["logged_out_at"],
    )
    assert set(after) == set(_FIELDS)  # no "purged" state column exists to set


# --- 清除不讓已失效的登入狀態復活 ----------------------------------------------------------


async def test_a_scrubbed_session_does_not_come_back_to_life(
    worker: LabelSuiteCelery, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S43] A scrubbed session does not come back to life."""

    await add_user(account_db)
    browser = Browser(client)
    assert (await browser.sign_in()).status_code == 201
    stale = dict(browser.cookies)
    assert (await browser.sign_out()).status_code == 204
    [session_id] = (await account_db.execute(select(AccountSession.id))).scalars().all()
    logged_out = (await _row(account_db, session_id) or {})["logged_out_at"]
    assert logged_out is not None

    outcome = _purge(
        worker,
        clock=lambda: datetime.now(UTC) + timedelta(days=400),
        references=ReferencedSessions([session_id]),
    )

    assert outcome.scrubbed == 1
    replay = Browser(client)
    replay.cookies = stale
    me = await replay.me()
    refreshed = await replay.refresh()
    assert (me.status_code, me.json()["code"]) == (401, "AUTH_REQUIRED")
    assert (refreshed.status_code, refreshed.json()["code"]) == (401, "ACCOUNT_SESSION_INVALID")
    after = await _row(account_db, session_id)
    assert after is not None
    assert after["logged_out_at"] == logged_out and after["source_info"] is None


# --- 登入狀態的結束時刻 ---------------------------------------------------------------------


async def test_a_natural_end_is_the_earlier_of_the_two_limits(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    session_id = await _session(
        account_db,
        user,
        started=datetime(2025, 1, 1, tzinfo=UTC),
        seen=datetime(2025, 1, 10, tzinfo=UTC),
    )

    _purge(worker, clock=lambda: datetime(2026, 2, 17, 12, tzinfo=UTC))

    assert await _row(account_db, session_id) is None


async def test_thirteen_months_before_a_month_end_takes_the_last_day(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    february = await _session(account_db, user, ended=datetime(2026, 2, 28, tzinfo=UTC))
    march = await _session(account_db, user, ended=datetime(2026, 3, 1, tzinfo=UTC))
    before = await _row(account_db, march)

    _purge(worker, clock=lambda: datetime(2027, 3, 31, tzinfo=UTC))

    assert await _row(account_db, february) is None
    assert await _row(account_db, march) == before


# --- 清除可重跑且分批進行 -------------------------------------------------------------------


async def test_running_again_the_same_day_changes_nothing(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    kept = await _session(account_db, user, ended=_months_ago(14))
    await _session(account_db, user, ended=_months_ago(14))
    references = ReferencedSessions([kept])
    _purge(worker, references=references)
    before = await _row(account_db, kept)

    again = _purge(worker, references=references)

    assert again == RetentionOutcome(removed=0, scrubbed=0, batches=0, complete=True)
    assert await _row(account_db, kept) == before


async def test_a_run_out_of_time_keeps_its_committed_batches(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    ids = [await _session(account_db, user, ended=_months_ago(14)) for _ in range(5)]
    policy = RetentionPolicy(batch_size=2, time_budget=timedelta(minutes=4))

    first = _purge(worker, policy=policy, timer=SteppingTimer(120.0))

    remaining = [i for i in ids if await _row(account_db, i) is not None]
    assert first == RetentionOutcome(removed=4, scrubbed=0, batches=2, complete=False)
    assert len(remaining) == 1

    second = _purge(worker, policy=policy, timer=SteppingTimer(120.0))

    assert second.complete is True
    assert [i for i in ids if await _row(account_db, i) is not None] == []


async def test_a_wall_clock_jump_forward_does_not_shorten_the_budget(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    ids = [await _session(account_db, user, ended=_months_ago(14)) for _ in range(6)]
    policy = RetentionPolicy(batch_size=2, time_budget=timedelta(minutes=4))
    wall = SteppingClock(NOW, timedelta(days=1))

    first = _purge(worker, policy=policy, clock=wall, timer=SteppingTimer(120.0))

    assert first == RetentionOutcome(removed=4, scrubbed=0, batches=2, complete=False)
    assert len([i for i in ids if await _row(account_db, i) is not None]) == 2

    second = _purge(worker, policy=policy, timer=SteppingTimer(120.0))

    assert second.complete is True
    assert [i for i in ids if await _row(account_db, i) is not None] == []


async def test_a_wall_clock_jump_back_does_not_extend_the_budget(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    ids = [await _session(account_db, user, ended=_months_ago(14)) for _ in range(6)]
    policy = RetentionPolicy(batch_size=2, time_budget=timedelta(minutes=4))
    wall = SteppingClock(NOW, timedelta(days=-1))

    outcome = _purge(worker, policy=policy, clock=wall, timer=SteppingTimer(120.0))

    assert outcome == RetentionOutcome(removed=4, scrubbed=0, batches=2, complete=False)
    assert len([i for i in ids if await _row(account_db, i) is not None]) == 2


async def test_the_cutoff_still_follows_the_wall_clock(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    session_id = await _session(account_db, user, ended=_months_ago(13, days=1))
    before = await _row(account_db, session_id)

    early = _purge(worker, clock=lambda: NOW - timedelta(days=2), timer=SteppingTimer(1e6))

    assert early == RetentionOutcome(removed=0, scrubbed=0, batches=0, complete=True)
    assert await _row(account_db, session_id) == before

    now = _purge(worker, clock=lambda: NOW, timer=SteppingTimer(1e6))

    assert now == RetentionOutcome(removed=1, scrubbed=0, batches=1, complete=False)
    assert await _row(account_db, session_id) is None


async def test_a_failing_batch_keeps_the_batches_before_it(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    ids = sorted([await _session(account_db, user, ended=_months_ago(14)) for _ in range(4)])
    second_batch = {i: await _row(account_db, i) for i in ids[2:]}
    error = OperationalError("DELETE FROM account_session", {}, Exception("database is locked"))

    with pytest.raises(OperationalError) as raised:
        _purge(
            worker,
            policy=RetentionPolicy(batch_size=2),
            references=FailingReferences(error, fail_on=2),
        )

    assert raised.value is error
    assert str(raised.value) == str(error)
    for session_id in ids[:2]:
        assert await _row(account_db, session_id) is None
    for session_id, before in second_batch.items():
        assert await _row(account_db, session_id) == before
