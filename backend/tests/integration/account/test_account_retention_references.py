"""The daily purge asks the annotation history which sessions it refers to (annotation-history D9).

Covers the spec ``account-retention`` requirements "不知道有沒有被引用時不清除登入紀錄" and
"結束滿十三個月但仍被引用的紀錄只清登入來源資訊" with real history events, and the
``annotation-history`` scenario "登入來源清掉後耗時不變". The task runs on a Celery app with the
sources registered by name, as ``app.worker`` does it, and once as the real ``app.worker`` in a
process of its own.
"""

import json
import os
import secrets
import subprocess
import sys
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.celery_app import LabelSuiteCelery, create_celery_app, database_of
from app.core.clock import months_before
from app.core.config import WorkerSettings
from app.modules.account import tasks as account_tasks
from app.modules.account.models import AccountRefreshToken, AccountSession
from app.modules.task.history_types import HistoryTimedRow, WorkTiming
from app.modules.task.models import AnnotationHistoryEvent
from tests.conftest import BACKEND_DIR, make_test_database_settings
from tests.support.history import (
    AT,
    GivenStandings,
    HistoryScene,
    add_event,
    add_scene,
    submit_slot,
)
from tests.support.history_reading import timeline

pytestmark = pytest.mark.integration

HISTORY = "app.modules.task.service.history_session_references:HistorySessionReferences"
SOURCE = json.dumps({"address": "203.0.113.9", "userAgent": "Probe/1.0"})
_HERE = f"{__name__}:"


class FirstSource:
    """Refers to the sessions a test puts here; registered by name, so it is made bare."""

    ids: frozenset[uuid.UUID] = frozenset()

    def referenced(self, db: Session, session_ids: Any) -> set[uuid.UUID]:
        """Return the ones in this batch."""
        return set(self.ids & set(session_ids))


class SecondSource(FirstSource):
    """Another source with sessions of its own."""

    ids: frozenset[uuid.UUID] = frozenset()


class LostSource:
    """A source whose question cannot be answered."""

    def referenced(self, db: Session, session_ids: Any) -> set[uuid.UUID]:
        """Fail, as a query on a broken connection does."""
        raise ConnectionError("the source is not there")


class NoSource:
    """Something that is no source at all."""


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    """The platform's Celery app on the same test database, with no source registered."""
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
    finally:
        db = database_of(app)
        assert db is not None
        db.dispose()


def _run(app: LabelSuiteCelery, *sources: str) -> None:
    app.conf.session_reference_sources = sources
    app.tasks[account_tasks.PURGE_LOGIN_SESSIONS].apply(throw=True)


async def _due_session(db: AsyncSession, user_id: uuid.UUID) -> uuid.UUID:
    """Add a session that ended 14 months ago, with a refresh token."""
    ended = months_before(datetime.now(UTC), 14)
    session = AccountSession(
        id=uuid.uuid4(),
        user_id=user_id,
        started_at=ended - timedelta(days=1),
        last_seen_at=ended,
        revoked_at=ended,
        logged_out_at=ended,
        source_info=SOURCE,
    )
    db.add(session)
    await db.flush()
    db.add(
        AccountRefreshToken(
            id=uuid.uuid4(),
            session_id=session.id,
            token_hash=secrets.token_hex(32),
            issued_at=session.started_at,
            expires_at=ended,
        )
    )
    await db.commit()
    return session.id


async def _state(db: AsyncSession, *sessions: uuid.UUID) -> list[Any]:
    """Return every column of the sessions with their number of tokens; ``None`` when gone."""
    await db.rollback()
    states: list[Any] = []
    for session_id in sessions:
        table = AccountSession.__table__
        row = (await db.execute(select(table).where(table.c.id == session_id))).one_or_none()
        tokens = await db.scalars(
            select(AccountRefreshToken.id).where(AccountRefreshToken.session_id == session_id)
        )
        states.append(None if row is None else (dict(row._mapping), len(list(tokens))))
    return states


async def _used(db: AsyncSession, scene: HistoryScene) -> uuid.UUID:
    """Return a due session in which the first annotator submitted, taking 60 seconds."""
    author, slot = scene.annotators[0], scene.slots[0]
    session_id = await _due_session(db, author.user_id)
    await submit_slot(db, slot)
    await add_event(
        db,
        slot,
        author,
        "submitted",
        "referring",
        timing=WorkTiming.measured(AT, 60_000),
        session_id=session_id,
    )
    return session_id


async def test_a_session_the_history_refers_to_stays_and_another_goes(
    worker: LabelSuiteCelery, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """每日清除對被引用與沒被引用的登入紀錄各走各的; [01-05-S41] with a real event."""
    scene = await add_scene(account_db)
    kept = await _used(account_db, scene)
    gone = await _due_session(account_db, scene.annotators[1].user_id)
    ((before, tokens),) = await _state(account_db, kept)
    events = select(AnnotationHistoryEvent.__table__)
    history = [tuple(row) for row in await account_db.execute(events)]
    caplog.set_level("INFO", logger=account_tasks.__name__)

    _run(worker, HISTORY)

    after, missing = await _state(account_db, kept, gone)
    assert after == ({**before, "source_info": None}, tokens)
    assert missing is None
    assert [tuple(row) for row in await account_db.execute(events)] == history
    assert "removed=1 scrubbed=1 batches=1 complete=true" in caplog.text


async def test_the_time_worked_is_the_same_without_the_source_of_the_session(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """登入來源清掉後耗時不變."""
    scene = await add_scene(account_db)
    session_id = await _used(account_db, scene)
    slot, reviewer = scene.slots[0], scene.reviewer
    standings = GivenStandings().give(reviewer, slot, reviews=True)
    before = await timeline(account_db, reviewer, slot, standings, task_id=scene.task_id)

    _run(worker, HISTORY)

    ((session, _),) = await _state(account_db, session_id)
    after = await timeline(account_db, reviewer, slot, standings, task_id=scene.task_id)
    assert session["source_info"] is None
    assert after == before
    assert after is not None
    assert isinstance(after[0], HistoryTimedRow)
    assert (after[0].timing.state, after[0].timing.lead_time_ms) == ("measured", 60_000)


async def test_one_source_that_refers_to_a_session_is_enough(
    worker: LabelSuiteCelery, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """任何一個來源引用就保留."""
    scene = await add_scene(account_db)
    first, second, neither = [
        await _due_session(account_db, scene.reviewer.user_id) for _ in range(3)
    ]
    monkeypatch.setattr(FirstSource, "ids", frozenset({first}))
    monkeypatch.setattr(SecondSource, "ids", frozenset({second}))

    _run(worker, f"{_HERE}FirstSource", f"{_HERE}SecondSource")

    kept_first, kept_second, gone = await _state(account_db, first, second, neither)
    assert kept_first[0]["source_info"] is None
    assert kept_second[0]["source_info"] is None
    assert gone is None


@pytest.mark.parametrize(
    "sources",
    [
        (),
        ("app.modules.task.service.not_there:HistorySessionReferences",),
        ("app.modules.task.service.history_session_references:NotThere",),
        ("app.modules.task.service.history_session_references",),
        (f"{_HERE}NoSource",),
        (HISTORY, f"{_HERE}NotThere"),
    ],
    ids=["none", "no-module", "no-class", "no-name", "no-source", "second-missing"],
)
async def test_without_every_registered_source_nothing_is_purged(
    worker: LabelSuiteCelery, account_db: AsyncSession, sources: tuple[str, ...]
) -> None:
    """沒有登記引用來源時什麼都不刪."""
    scene = await add_scene(account_db)
    due = await _due_session(account_db, scene.reviewer.user_id)
    before = await _state(account_db, due)

    with pytest.raises(RuntimeError, match="session reference source"):
        _run(worker, *sources)

    assert await _state(account_db, due) == before


async def test_an_app_that_never_heard_of_sources_purges_nothing(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    scene = await add_scene(account_db)
    due = await _due_session(account_db, scene.reviewer.user_id)
    before = await _state(account_db, due)

    with pytest.raises(RuntimeError, match="session reference source"):
        worker.tasks[account_tasks.PURGE_LOGIN_SESSIONS].apply(throw=True)

    assert await _state(account_db, due) == before


async def test_a_source_that_cannot_answer_stops_the_whole_batch(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """查詢引用失敗時那一批什麼都不動."""
    scene = await add_scene(account_db)
    used = await _used(account_db, scene)
    unused = await _due_session(account_db, scene.reviewer.user_id)
    before = await _state(account_db, used, unused)

    with pytest.raises(ConnectionError, match="the source is not there"):
        _run(worker, HISTORY, f"{_HERE}LostSource")

    assert await _state(account_db, used, unused) == before


_REAL_WORKER = f"""
from app import worker
worker.celery_app.loader.import_default_modules()
worker.celery_app.tasks["{account_tasks.PURGE_LOGIN_SESSIONS}"].apply(throw=True)
"""


async def test_the_real_worker_keeps_what_the_history_refers_to(
    tmp_path: Path, account_db: AsyncSession
) -> None:
    """滿 13 個月但被引用只清個資: with the registration that is really deployed."""
    scene = await add_scene(account_db)
    kept = await _used(account_db, scene)
    gone = await _due_session(account_db, scene.reviewer.user_id)
    await account_db.rollback()
    database = make_test_database_settings(tmp_path)
    env = {
        "PATH": os.environ.get("PATH", ""),
        "PYTHONPATH": str(BACKEND_DIR),
        "SQLITE_PATH": str(database.sqlite_path),
        "REDIS_URL": "redis://127.0.0.1:1",
    }
    if database.database_url is not None:
        env["DATABASE_URL"] = str(database.database_url)

    result = subprocess.run(  # noqa: S603, ASYNC221 - fixed argv, no shell; nothing else waits
        [sys.executable, "-c", _REAL_WORKER],
        cwd=tmp_path,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    after, missing = await _state(account_db, kept, gone)
    assert after[0]["source_info"] is None
    assert missing is None
