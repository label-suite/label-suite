"""Integration tests for ``WorkerDatabase.session()`` on both tiers (worker-db-session D4, D5).

Spec ``worker-database``, the ``WorkerDatabase`` half of:

- "worker 內的工作讀寫資料庫並在結束時釋放連線"
- "工作出錯時放棄未確認的變更並釋放連線後往上丟"
- "例外之前已確認的變更保留"
- "同一個工作分批確認後仍讀得到上一批的結果"
- "沒有 commit 就離開 with，變更不保留"
- the rollback half of "Lite 層 worker 與 API 同時寫入同一個 SQLite 檔"

The public entry ``worker_session`` is covered in ``test_worker_session.py``.

Rows go into the existing ``users`` table of the migrated test database (SQLite under
``tmp_path``, or PostgreSQL with ``TEST_DATABASE_URL``); ``clear_accounts`` empties the account
tables before and after each test, because PostgreSQL runs share one database.
"""

import logging
import sqlite3
import threading
import time
import uuid
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event, select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core import db as core_db
from app.core.config import DatabaseSettings
from app.core.worker_db import WorkerDatabase
from app.modules.account.models import User
from tests.conftest import make_test_database_settings, run_alembic
from tests.integration.conftest import clear_accounts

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
def database(tmp_path: Path, accounts: AsyncEngine) -> Iterator[WorkerDatabase]:
    """Yield a ``WorkerDatabase`` on the migrated test database and dispose of it afterwards."""
    worker_database = WorkerDatabase(make_test_database_settings(tmp_path))
    try:
        yield worker_database
    finally:
        worker_database.dispose()


def new_user(email: str) -> User:
    """Return an unsaved account row with every required column set."""
    return User(id=uuid.uuid4(), email=email, name="Worker", role="user", is_active=True)


def emails(database: WorkerDatabase) -> list[str]:
    """Return every account e-mail, read through a fresh session."""
    with database.session() as db:
        return list(db.scalars(select(User.email).order_by(User.email)))


def checked_out(database: WorkerDatabase) -> int:
    assert database.engine is not None
    return int(database.engine.pool.checkedout())  # type: ignore[attr-defined]


class _TaskFailed(Exception):
    """The error a task raises inside the session."""


def test_a_committed_row_reads_back_and_the_connection_is_returned(
    database: WorkerDatabase,
) -> None:
    with database.session() as db:
        db.add(new_user("first@example.com"))
        db.commit()
        read = db.scalars(select(User).where(User.email == "first@example.com")).one()
        assert read.name == "Worker"

    assert checked_out(database) == 0
    assert emails(database) == ["first@example.com"]


def test_an_error_discards_uncommitted_rows_returns_the_connection_and_is_reraised(
    database: WorkerDatabase, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    error = _TaskFailed("boom")

    with pytest.raises(_TaskFailed) as excinfo, database.session() as db:
        db.add(new_user("lost@example.com"))
        db.flush()
        raise error

    assert excinfo.value is error
    assert checked_out(database) == 0
    assert emails(database) == []
    assert [r for r in caplog.records if r.name.startswith("app.")] == []


def test_rows_committed_before_an_error_are_kept(database: WorkerDatabase) -> None:
    with pytest.raises(_TaskFailed), database.session() as db:
        db.add(new_user("kept@example.com"))
        db.commit()
        db.add(new_user("lost@example.com"))
        db.flush()
        raise _TaskFailed

    assert emails(database) == ["kept@example.com"]


def test_a_batch_stays_readable_after_commit_without_a_query(database: WorkerDatabase) -> None:
    statements: list[str] = []
    with database.session() as db:
        first_batch = [new_user("a1@example.com"), new_user("a2@example.com")]
        db.add_all(first_batch)
        db.commit()

        assert database.engine is not None

        def record(*args: Any) -> None:
            statements.append(str(args[2]))

        event.listen(database.engine, "before_cursor_execute", record)
        try:
            read = [user.email for user in first_batch]
        finally:
            event.remove(database.engine, "before_cursor_execute", record)
        assert read == ["a1@example.com", "a2@example.com"]
        assert statements == []

        db.add(new_user("b1@example.com"))
        db.commit()

    assert emails(database) == ["a1@example.com", "a2@example.com", "b1@example.com"]


def test_leaving_without_commit_keeps_nothing(database: WorkerDatabase) -> None:
    with database.session() as db:
        db.add(new_user("uncommitted@example.com"))
        db.flush()

    assert checked_out(database) == 0
    assert emails(database) == []


async def test_a_lite_write_locked_past_the_timeout_is_rolled_back_and_released(
    tmp_path: Path,
) -> None:
    settings = make_test_database_settings(tmp_path).model_copy(
        update={"database_url": None, "sqlite_path": tmp_path / "lite.db"}
    )
    engine = core_db.create_engine(settings)
    try:
        await run_alembic(engine, "upgrade", "head")
    finally:
        await engine.dispose()
    database = WorkerDatabase(settings, busy_timeout_seconds=1)
    holder = sqlite3.connect(settings.sqlite_path, isolation_level=None)
    holder.execute("BEGIN IMMEDIATE")
    started = time.monotonic()
    try:
        with (
            pytest.raises(OperationalError, match="database is locked"),
            database.session() as db,
        ):
            db.add(new_user("locked@example.com"))
            db.commit()
        waited = time.monotonic() - started
        assert 0.5 <= waited < 10
        assert checked_out(database) == 0
        holder.execute("ROLLBACK")
        assert emails(database) == []
    finally:
        holder.close()
        database.dispose()


def test_a_lite_worker_session_has_foreign_keys_and_a_thirty_second_busy_timeout(
    tmp_path: Path,
) -> None:
    """Scenario: SQLite 同步連線啟用外鍵並設有界的等鎖時間."""
    settings = DatabaseSettings(database_url=None, sqlite_path=tmp_path / "lite.db")
    database = WorkerDatabase(settings)
    bounded = WorkerDatabase(settings, busy_timeout_seconds=1)
    try:
        with database.session() as db:
            assert db.scalar(text("PRAGMA foreign_keys")) == 1
            assert db.scalar(text("PRAGMA busy_timeout")) == 30_000
            assert db.scalar(text("PRAGMA journal_mode")) == "delete"
        with bounded.session() as db:
            assert db.scalar(text("PRAGMA busy_timeout")) == 1_000
    finally:
        database.dispose()
        bounded.dispose()


async def test_a_lite_worker_write_waits_for_the_other_writer_and_then_succeeds(
    tmp_path: Path,
) -> None:
    """Scenario: Lite 層 worker 與 API 同時寫入同一個 SQLite 檔 (the lock is released in time)."""
    settings = DatabaseSettings(database_url=None, sqlite_path=tmp_path / "lite.db")
    engine = core_db.create_engine(settings)
    try:
        await run_alembic(engine, "upgrade", "head")
    finally:
        await engine.dispose()
    database = WorkerDatabase(settings)
    holder = sqlite3.connect(settings.sqlite_path, isolation_level=None, check_same_thread=False)
    holder.execute("BEGIN IMMEDIATE")
    release = threading.Timer(0.5, holder.execute, args=("COMMIT",))
    release.start()
    try:
        with database.session() as db:
            db.add(new_user("waited@example.com"))
            db.commit()
        assert emails(database) == ["waited@example.com"]
    finally:
        release.join()
        holder.close()
        database.dispose()
