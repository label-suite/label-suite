"""Integration tests for ``worker_session`` used from inside a Celery task (worker-db-session D7).

Spec ``worker-database``, through the public entry and on both tiers:

- "worker 內的工作讀寫資料庫並在結束時釋放連線"
- "工作出錯時放棄未確認的變更並釋放連線後往上丟" and "例外之前已確認的變更保留"
- "同一個工作分批確認後仍讀得到上一批的結果"
- "同步 session 讀回的時間與非同步寫入一致"

The tasks live in ``tests.support.worker_db`` and are not registered in ``app.worker``. The app
comes from ``create_celery_app`` on the migrated test database, and each task runs with
``Task.apply(..., throw=True)``: ``CELERY_TASK_ALWAYS_EAGER`` cannot be combined with
``DATABASE_URL``, so the PostgreSQL round cannot use it.
"""

import logging
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker
from sqlalchemy.orm import Session

from app.core.celery_app import LabelSuiteCelery, create_celery_app, database_of, worker_session
from app.core.config import WorkerSettings
from app.core.db import is_core_session
from app.core.worker_db import WorkerDatabase
from app.modules.account.models import User
from tests.conftest import make_test_database_settings
from tests.integration.conftest import clear_accounts
from tests.support import worker_db as probe

pytestmark = pytest.mark.integration


@pytest.fixture
async def accounts(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the migrated test engine with no account rows, and empty them again afterwards."""
    await clear_accounts(migrated_engine)
    try:
        yield migrated_engine
    finally:
        await clear_accounts(migrated_engine)


@pytest.fixture
def celery_app(tmp_path: Path, accounts: AsyncEngine) -> Iterator[LabelSuiteCelery]:
    """Yield the platform's Celery app on the migrated test database; dispose of its engine."""
    database = make_test_database_settings(tmp_path)
    settings = WorkerSettings(
        database_url=database.database_url,
        sqlite_path=database.sqlite_path,
        redis_url="redis://127.0.0.1:1",
        resend_api_key=None,
        mail_from=None,
        resend_api_base_url=None,
        celery_task_always_eager=False,
        log_level="INFO",
    )
    app = create_celery_app(settings)
    try:
        yield app
    finally:
        db = database_of(app)
        assert db is not None
        db.dispose()


def _database(app: LabelSuiteCelery) -> WorkerDatabase:
    database = database_of(app)
    assert database is not None
    return database


def _checked_out(app: LabelSuiteCelery) -> int:
    engine = _database(app).engine
    assert engine is not None
    return int(engine.pool.checkedout())  # type: ignore[attr-defined]


def _emails(app: LabelSuiteCelery) -> list[str]:
    with worker_session(app) as db:
        return list(db.scalars(select(User.email).order_by(User.email)))


def test_a_worker_session_is_exactly_a_session(celery_app: LabelSuiteCelery) -> None:
    """Core declares the worker session as exactly ``Session``, never a subclass."""
    with worker_session(celery_app) as session:
        assert type(session) is Session
        assert is_core_session(session, "worker") is True
        assert is_core_session(session, "request") is False


def test_a_task_writes_commits_and_reads_back_then_returns_the_connection(
    celery_app: LabelSuiteCelery,
) -> None:
    result = celery_app.tasks[probe.WRITE_AND_READ_TASK_NAME].apply(
        args=("task@example.com",), throw=True
    )

    assert result.get() == "task@example.com"
    assert _checked_out(celery_app) == 0
    assert _emails(celery_app) == ["task@example.com"]


def test_a_failing_task_keeps_committed_rows_drops_the_rest_and_reraises_unlogged(
    celery_app: LabelSuiteCelery, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)

    with pytest.raises(probe.ProbeTaskFailed, match="^CANARY-boom$"):
        celery_app.tasks[probe.FAILING_TASK_NAME].apply(
            args=(["kept@example.com"], "lost@example.com", "CANARY-boom"), throw=True
        )

    assert _checked_out(celery_app) == 0
    assert _emails(celery_app) == ["kept@example.com"]
    assert [r for r in caplog.records if r.name.startswith("app.")] == []


def test_a_task_that_fails_before_any_commit_leaves_no_row(celery_app: LabelSuiteCelery) -> None:
    with pytest.raises(probe.ProbeTaskFailed):
        celery_app.tasks[probe.FAILING_TASK_NAME].apply(
            args=([], "lost@example.com", "boom"), throw=True
        )

    assert _checked_out(celery_app) == 0
    assert _emails(celery_app) == []


def test_a_task_committing_in_batches_reads_earlier_batches_without_a_query(
    celery_app: LabelSuiteCelery,
) -> None:
    with worker_session(celery_app):
        pass  # builds the engine so the statement listener can attach before the task runs
    engine = _database(celery_app).engine
    assert engine is not None
    selects: list[str] = []

    def record(*args: Any) -> None:
        statement = str(args[2])
        if statement.lstrip().upper().startswith("SELECT"):
            selects.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        result = celery_app.tasks[probe.BATCHES_TASK_NAME].apply(
            args=([["a1@example.com", "a2@example.com"], ["b1@example.com"]],), throw=True
        )
    finally:
        event.remove(engine, "before_cursor_execute", record)

    assert result.get() == ["a1@example.com", "a2@example.com", "b1@example.com"]
    assert selects == []
    assert _emails(celery_app) == ["a1@example.com", "a2@example.com", "b1@example.com"]


async def test_a_time_written_async_reads_back_as_the_same_utc_value_in_worker_session(
    celery_app: LabelSuiteCelery, accounts: AsyncEngine
) -> None:
    written = datetime(2026, 11, 30, 2, 0, 0, 654321, tzinfo=timezone(timedelta(hours=8)))
    user_id = uuid.uuid4()
    async with async_sessionmaker(accounts)() as session:
        session.add(
            User(
                id=user_id,
                email="time@example.com",
                name="Time",
                role="user",
                is_active=True,
                created_at=written,
                updated_at=written,
            )
        )
        await session.commit()

    with worker_session(celery_app) as db:
        read = db.scalars(select(User.created_at).where(User.id == user_id)).one()

    assert read.tzinfo is not None
    assert read.utcoffset() == timedelta(0)
    assert read == written.astimezone(UTC)
