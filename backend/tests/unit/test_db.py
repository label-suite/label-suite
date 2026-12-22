"""Unit tests for shared database infrastructure (backend-agent-rules B1, B4)."""

import sqlite3
from collections.abc import Callable
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Literal
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy import MetaData, text
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.dialects.postgresql.dml import Insert as PostgreSQLInsert
from sqlalchemy.dialects.sqlite.dml import Insert as SQLiteInsert
from sqlalchemy.engine import Dialect
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.config import DatabaseSettings
from app.core.db import (
    Base,
    UtcDateTime,
    create_engine,
    dialect_insert,
    get_db,
    is_core_session,
    is_write_conflict,
)


class DriverError(Exception):
    """Database-driver error stand-in exposing optional cross-driver fields."""

    def __init__(
        self,
        *,
        sqlite_errorcode: int | None = None,
        sqlstate: str | None = None,
        pgcode: str | None = None,
    ):
        super().__init__("driver error")
        self.sqlite_errorcode = sqlite_errorcode
        self.sqlstate = sqlstate
        self.pgcode = pgcode


class PgcodeDriverError(Exception):
    """psycopg2-shaped error exposing ``pgcode`` without ``sqlstate``."""

    def __init__(self, pgcode: str):
        super().__init__("driver error")
        self.pgcode = pgcode


def operational_error(
    *,
    sqlite_errorcode: int | None = None,
    sqlstate: str | None = None,
    pgcode: str | None = None,
) -> OperationalError:
    """Return a SQLAlchemy wrapper around a driver-shaped error."""
    return OperationalError(
        None,
        None,
        DriverError(sqlite_errorcode=sqlite_errorcode, sqlstate=sqlstate, pgcode=pgcode),
    )


def psycopg2_operational_error(pgcode: str) -> OperationalError:
    """Return a SQLAlchemy wrapper around a pgcode-only driver error."""
    return OperationalError(None, None, PgcodeDriverError(pgcode))


@pytest.mark.parametrize(
    "code",
    [sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED, sqlite3.SQLITE_BUSY | (1 << 8)],
    ids=["busy", "locked", "extended-busy"],
)
def test_write_conflict_accepts_sqlite_busy_and_locked_codes(code: int) -> None:
    assert is_write_conflict(operational_error(sqlite_errorcode=code)) is True


@pytest.mark.parametrize("sqlstate", ["40001", "40P01", "55P03"])
def test_write_conflict_accepts_postgresql_concurrency_states(sqlstate: str) -> None:
    assert is_write_conflict(operational_error(sqlstate=sqlstate)) is True


@pytest.mark.parametrize("pgcode", ["40001", "40P01", "55P03"])
def test_write_conflict_accepts_psycopg2_concurrency_codes(pgcode: str) -> None:
    assert is_write_conflict(psycopg2_operational_error(pgcode)) is True


def test_write_conflict_rejects_other_psycopg2_codes() -> None:
    assert is_write_conflict(psycopg2_operational_error("23505")) is False


def test_write_conflict_prefers_sqlstate_to_pgcode() -> None:
    error = operational_error(sqlstate="23505", pgcode="40001")

    assert is_write_conflict(error) is False


@pytest.mark.parametrize(
    "error",
    [
        RuntimeError("not a database error"),
        operational_error(sqlite_errorcode=sqlite3.SQLITE_CONSTRAINT),
        operational_error(sqlstate="23505"),
        OperationalError(
            None,
            None,
            DriverError(sqlite_errorcode=sqlite3.SQLITE_BUSY),
            connection_invalidated=True,
        ),
    ],
    ids=["not-dbapi", "sqlite-other", "postgresql-other", "invalidated-connection"],
)
def test_write_conflict_rejects_non_retryable_errors(error: BaseException) -> None:
    assert is_write_conflict(error) is False


def _request_with_session(session: Any) -> Any:
    """Build a request stand-in whose ``app.state.sessionmaker`` yields ``session``."""
    context = MagicMock()
    context.__aenter__ = AsyncMock(return_value=session)
    context.__aexit__ = AsyncMock(return_value=False)
    sessionmaker = MagicMock(return_value=context)
    return SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(sessionmaker=sessionmaker)))


async def test_get_db_yields_one_session_and_closes_it_without_commit() -> None:
    session = AsyncMock()
    request = _request_with_session(session)
    dependency = get_db(request)

    yielded = await anext(dependency)
    with pytest.raises(StopAsyncIteration):
        await anext(dependency)

    assert yielded is session
    request.app.state.sessionmaker.assert_called_once_with()
    request.app.state.sessionmaker.return_value.__aexit__.assert_awaited_once()
    session.commit.assert_not_awaited()
    session.rollback.assert_not_awaited()


async def test_get_db_rolls_back_and_reraises_on_exception_without_commit() -> None:
    session = AsyncMock()
    request = _request_with_session(session)
    dependency = get_db(request)
    await anext(dependency)

    with pytest.raises(RuntimeError, match="boom"):
        await dependency.athrow(RuntimeError("boom"))

    session.rollback.assert_awaited_once()
    session.commit.assert_not_awaited()
    request.app.state.sessionmaker.return_value.__aexit__.assert_awaited_once()


@pytest.mark.parametrize(
    "database_url", [None, "postgresql://u:pw@127.0.0.1:1/x"], ids=["lite", "production"]
)
async def test_engine_hides_bound_parameters_from_errors_and_logs(
    tmp_path: Path, database_url: str | None
) -> None:
    engine = create_engine(
        DatabaseSettings(database_url=database_url, sqlite_path=tmp_path / "x.db")
    )
    try:
        assert engine.sync_engine.hide_parameters is True
    finally:
        await engine.dispose()


SQLITE = sqlite.dialect()
POSTGRES = postgresql.dialect()
TAIPEI = timezone(timedelta(hours=8))


@pytest.mark.parametrize("dialect", [SQLITE, POSTGRES], ids=["sqlite", "postgresql"])
def test_utc_datetime_rejects_a_naive_value(dialect: Dialect) -> None:
    with pytest.raises(ValueError, match="timezone-aware"):
        UtcDateTime().process_bind_param(datetime(2026, 1, 1, 12, 0), dialect)


def test_utc_datetime_stores_utc_without_offset_on_sqlite() -> None:
    stored = UtcDateTime().process_bind_param(datetime(2026, 1, 1, 8, 0, tzinfo=TAIPEI), SQLITE)

    assert stored == datetime(2026, 1, 1, 0, 0)
    assert stored is not None and stored.tzinfo is None


def test_utc_datetime_stores_utc_with_offset_on_postgresql() -> None:
    stored = UtcDateTime().process_bind_param(datetime(2026, 1, 1, 8, 0, tzinfo=TAIPEI), POSTGRES)

    assert stored == datetime(2026, 1, 1, 0, 0, tzinfo=UTC)
    assert stored is not None and stored.tzinfo is UTC


@pytest.mark.parametrize(
    "raw",
    [datetime(2026, 1, 1, 0, 0), datetime(2026, 1, 1, 8, 0, tzinfo=TAIPEI)],
    ids=["naive-from-sqlite", "aware-from-postgresql"],
)
@pytest.mark.parametrize("dialect", [SQLITE, POSTGRES], ids=["sqlite", "postgresql"])
def test_utc_datetime_reads_back_an_aware_utc_value(raw: datetime, dialect: Dialect) -> None:
    loaded = UtcDateTime().process_result_value(raw, dialect)

    expected = datetime(2026, 1, 1, 0, 0, tzinfo=UTC)
    if raw.tzinfo is not None:
        expected = raw.astimezone(UTC)
    assert loaded == expected
    assert loaded is not None and loaded.tzinfo is UTC


@pytest.mark.parametrize("dialect", [SQLITE, POSTGRES], ids=["sqlite", "postgresql"])
def test_utc_datetime_passes_none_through(dialect: Dialect) -> None:
    assert UtcDateTime().process_bind_param(None, dialect) is None
    assert UtcDateTime().process_result_value(None, dialect) is None


def test_utc_datetime_is_a_timezone_aware_column_type() -> None:
    assert UtcDateTime().impl.timezone is True


class _AsyncSessionSubclass(AsyncSession):
    """A subclass of ``AsyncSession``; core never hands one out."""


class _SessionSubclass(Session):
    """A subclass of ``Session``; core never hands one out."""


class _SessionProxy:
    """Forwards every attribute to a real session, as a wrapper might."""

    def __init__(self, inner: object) -> None:
        self._inner = inner

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)


def test_is_core_session_accepts_an_async_session_only_as_a_request_session() -> None:
    session = AsyncSession()

    assert is_core_session(session, "request") is True
    assert is_core_session(session, "worker") is False


def test_is_core_session_accepts_a_sync_session_only_as_a_worker_session() -> None:
    session = Session()

    assert is_core_session(session, "worker") is True
    assert is_core_session(session, "request") is False


@pytest.mark.parametrize(
    "candidate",
    [
        pytest.param(lambda: _SessionProxy(AsyncSession()), id="proxy-around-async-session"),
        pytest.param(lambda: _SessionProxy(Session()), id="proxy-around-sync-session"),
        pytest.param(_AsyncSessionSubclass, id="async-session-subclass"),
        pytest.param(_SessionSubclass, id="sync-session-subclass"),
        pytest.param(object, id="arbitrary-object"),
        pytest.param(lambda: None, id="none"),
    ],
)
@pytest.mark.parametrize("kind", ["request", "worker"])
def test_is_core_session_refuses_proxies_subclasses_and_other_objects(
    candidate: Callable[[], object], kind: Literal["request", "worker"]
) -> None:
    assert is_core_session(candidate(), kind) is False


def test_is_core_session_sends_no_statement() -> None:
    bind = MagicMock()
    session = Session(bind=bind)

    assert is_core_session(session, "worker") is True
    assert bind.mock_calls == []


class _InsertTarget(Base):
    """A throwaway mapped class for the ``dialect_insert`` tests.

    Its own ``MetaData`` keeps the table out of the shared one, which the schema drift and
    comment tests compare with the migrations in the same process.
    """

    metadata = MetaData()
    __tablename__ = "dialect_insert_target"

    id: Mapped[int] = mapped_column(primary_key=True)


@pytest.mark.parametrize(
    ("dialect_name", "expected"),
    [("sqlite", SQLiteInsert), ("postgresql", PostgreSQLInsert)],
)
def test_dialect_insert_returns_the_bound_dialects_insert(
    dialect_name: str, expected: type
) -> None:
    session = MagicMock()
    session.get_bind.return_value.dialect.name = dialect_name

    assert type(dialect_insert(session, _InsertTarget)) is expected


def test_dialect_insert_rejects_an_unsupported_dialect() -> None:
    session = MagicMock()
    session.get_bind.return_value.dialect.name = "mysql"

    with pytest.raises(RuntimeError, match="unsupported_database"):
        dialect_insert(session, _InsertTarget)


@pytest.mark.parametrize(
    ("given", "expected"), [({}, 30_000), ({"busy_timeout_seconds": 1}, 1_000)]
)
async def test_a_lite_async_connection_waits_as_long_as_the_sync_one(
    tmp_path: Path, given: dict[str, float], expected: int
) -> None:
    """Scenario: 非同步連線用同樣的等鎖時間."""
    engine = create_engine(
        DatabaseSettings(database_url=None, sqlite_path=tmp_path / "x.db"), **given
    )
    try:
        async with engine.connect() as conn:
            assert await conn.scalar(text("PRAGMA busy_timeout")) == expected
    finally:
        await engine.dispose()
