"""Integration tests for the worker's sync engine, ``create_sync_engine`` (worker-db-session D3).

Covers spec ``worker-database``: "SQLite 同步連線啟用外鍵並設有界的等鎖時間" and "Lite 層 worker 與
API 同時寫入同一個 SQLite 檔", "PostgreSQL 同步連線帶連線逾時與借出前檢查", and the engine half of
"同步 session 讀回的時間與非同步寫入一致" on the selected test database.

The SQLite scenarios build their own Lite-tier settings on a file under ``tmp_path`` instead of
the selected test database, so they run in both rounds and the PostgreSQL round has no skipped
test (the ``backend-postgres`` CI job fails on any skip).

The ``sync_owner`` and ``sync_sample`` tables live on their own ``MetaData``; they never touch
``Base.metadata`` or a migration, and the fixture drops them even when a test fails.
"""

import sqlite3
import threading
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Column, Engine, ForeignKey, Integer, MetaData, Table, event, select, text
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core import db
from app.core.config import DatabaseSettings
from app.core.db import UtcDateTime, create_sync_engine, is_write_conflict
from tests.conftest import TEST_DATABASE_URL, make_test_database_settings

pytestmark = pytest.mark.integration
requires_postgres = pytest.mark.skipif(
    TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"
)

sync_metadata = MetaData()

owner_table = Table("sync_owner", sync_metadata, Column("id", Integer, primary_key=True))

sample_table = Table(
    "sync_sample",
    sync_metadata,
    Column("id", Integer, primary_key=True),
    Column("owner_id", Integer, ForeignKey("sync_owner.id"), nullable=True),
    Column("happened_at", UtcDateTime, nullable=True),
)


@pytest.fixture
async def sync_tables(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Create ``sync_owner`` and ``sync_sample`` with the async engine and always drop them."""
    async with db_engine.begin() as conn:
        await conn.run_sync(sync_metadata.drop_all)
        await conn.run_sync(sync_metadata.create_all)
    try:
        yield db_engine
    finally:
        async with db_engine.begin() as conn:
            await conn.run_sync(sync_metadata.drop_all)


@pytest.fixture
def sync_engine(tmp_path: Path) -> Iterator[Engine]:
    """Yield a sync engine on the selected test database and dispose of it afterwards."""
    engine = create_sync_engine(make_test_database_settings(tmp_path))
    try:
        yield engine
    finally:
        engine.dispose()


def _lite_settings(tmp_path: Path) -> DatabaseSettings:
    return DatabaseSettings(database_url=None, sqlite_path=tmp_path / "lite.db")


@pytest.fixture
def lite_engine(tmp_path: Path) -> Iterator[Engine]:
    """Yield a Lite-tier sync engine with ``sync_owner`` and ``sync_sample`` created."""
    engine = create_sync_engine(_lite_settings(tmp_path))
    sync_metadata.create_all(engine)
    try:
        yield engine
    finally:
        engine.dispose()


def _pragma(engine: Engine, name: str) -> Any:
    with engine.connect() as conn:
        return conn.execute(text(f"PRAGMA {name}")).scalar_one()


# --- SQLite foreign keys, busy timeout and journal mode --------------------------------


def test_sqlite_sync_connection_enables_foreign_keys_and_a_thirty_second_busy_timeout(
    lite_engine: Engine,
) -> None:
    assert db.SQLITE_BUSY_TIMEOUT_SECONDS == 30
    assert _pragma(lite_engine, "foreign_keys") == 1
    assert _pragma(lite_engine, "busy_timeout") == 30000
    assert str(_pragma(lite_engine, "journal_mode")).lower() == "delete"


def test_sqlite_sync_connection_rejects_a_foreign_key_violation(lite_engine: Engine) -> None:
    with lite_engine.connect() as conn, pytest.raises(IntegrityError):
        conn.execute(sample_table.insert().values(id=1, owner_id=999))
        conn.commit()


def test_sqlite_busy_timeout_follows_the_given_seconds(tmp_path: Path) -> None:
    engine = create_sync_engine(_lite_settings(tmp_path), busy_timeout_seconds=1)
    try:
        assert _pragma(engine, "busy_timeout") == 1000
    finally:
        engine.dispose()


def test_lite_sync_engine_creates_the_parent_directory(tmp_path: Path) -> None:
    db_path = tmp_path / "missing" / "nested" / "lite.db"

    engine = create_sync_engine(DatabaseSettings(database_url=None, sqlite_path=db_path))
    try:
        assert db_path.parent.is_dir()
        assert _pragma(engine, "foreign_keys") == 1
    finally:
        engine.dispose()


# --- Lite tier: the worker and the API write to the same SQLite file --------------------


def _hold_write_lock(path: Path) -> sqlite3.Connection:
    """Open a second connection to ``path`` that holds the write lock until it commits."""
    holder = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
    holder.execute("BEGIN IMMEDIATE")
    holder.execute("INSERT INTO sync_owner (id) VALUES (100)")
    return holder


def test_a_lite_write_waits_for_the_other_writer_and_then_succeeds(
    tmp_path: Path, lite_engine: Engine
) -> None:
    holder = _hold_write_lock(_lite_settings(tmp_path).sqlite_path)
    release = threading.Timer(0.5, holder.execute, args=("COMMIT",))
    release.start()
    try:
        with lite_engine.connect() as conn:
            conn.execute(owner_table.insert().values(id=1))
            conn.commit()
            ids = conn.execute(select(owner_table.c.id).order_by(owner_table.c.id)).scalars()
            assert list(ids) == [1, 100]
    finally:
        release.join()
        holder.close()


def test_a_lite_write_fails_as_database_is_locked_after_the_busy_timeout(
    tmp_path: Path, lite_engine: Engine
) -> None:
    engine = create_sync_engine(_lite_settings(tmp_path), busy_timeout_seconds=1)
    holder = _hold_write_lock(_lite_settings(tmp_path).sqlite_path)
    try:
        with engine.connect() as conn, pytest.raises(OperationalError, match="database is locked"):
            conn.execute(owner_table.insert().values(id=1))
        assert engine.pool.checkedout() == 0  # type: ignore[attr-defined]
    finally:
        holder.execute("ROLLBACK")
        holder.close()
        engine.dispose()


# --- PostgreSQL connection options ------------------------------------------------------


class _ConnectStopped(Exception):
    """Raised by the ``do_connect`` probe so no real connection is attempted."""


def test_postgresql_sync_engine_bounds_connecting_and_pings_before_use() -> None:
    engine = create_sync_engine(
        DatabaseSettings(database_url="postgresql://u:pw@127.0.0.1:1/x?application_name=w")
    )
    seen: dict[str, Any] = {}

    @event.listens_for(engine, "do_connect")
    def _capture(_dialect: Any, _record: Any, _cargs: Any, cparams: dict[str, Any]) -> None:
        seen.update(cparams)
        raise _ConnectStopped

    try:
        assert engine.dialect.driver == "psycopg2"
        assert engine.pool._pre_ping is True  # type: ignore[attr-defined]
        assert engine.hide_parameters is True
        with pytest.raises(_ConnectStopped), engine.connect():
            pass
        assert seen["connect_timeout"] == db.POSTGRES_CONNECT_TIMEOUT_SECONDS == 5
        assert seen["application_name"] == "w"
    finally:
        engine.dispose()


@pytest.mark.postgres
@requires_postgres
async def test_psycopg2_lock_error_is_recognised_as_a_write_conflict(
    sync_tables: AsyncEngine, sync_engine: Engine
) -> None:
    async with sync_tables.begin() as conn:
        await conn.execute(owner_table.insert().values(id=1))

    locked_row = select(owner_table).where(owner_table.c.id == 1).with_for_update()
    nowait_row = locked_row.with_for_update(nowait=True)
    with sync_engine.connect() as locker, sync_engine.connect() as contender:
        locker.execute(locked_row)
        with pytest.raises(OperationalError) as caught:
            contender.execute(nowait_row)
        contender.rollback()
        locker.rollback()

    assert getattr(caught.value.orig, "pgcode", None) == "55P03"
    assert is_write_conflict(caught.value) is True


def test_lite_sync_engine_hides_bound_parameters(lite_engine: Engine) -> None:
    assert lite_engine.hide_parameters is True


# --- UtcDateTime across drivers ---------------------------------------------------------


async def test_a_time_written_async_reads_back_as_the_same_utc_value_through_the_sync_engine(
    sync_tables: AsyncEngine, sync_engine: Engine
) -> None:
    written = datetime(2026, 11, 30, 10, 15, 30, 123456, tzinfo=timezone(timedelta(hours=8)))
    async with sync_tables.begin() as conn:
        await conn.execute(sample_table.insert().values(id=1, happened_at=written))

    with sync_engine.connect() as conn:
        read = conn.execute(select(sample_table.c.happened_at)).scalar_one()

    assert read.tzinfo is not None
    assert read.utcoffset() == timedelta(0)
    assert read == written
    assert read == written.astimezone(UTC)
