"""Database engines, request sessions and the declarative base (ADR-003 D7).

The engines are built from ``DatabaseSettings`` so the API, the worker and Alembic
derive the URL through the same code (backend-agent-rules B10): ``create_engine``
gives the API its async engine, ``create_sync_engine`` gives the worker its sync one.
The application creates the async engine and the sessionmaker in its lifespan and keeps
them on ``app.state``; the worker's ``WorkerDatabase`` holds the sync engine. Nothing
here is a module-level global (backend-agent-rules B3).

Transactions belong to the service layer: ``get_db`` opens one session per
request and rolls back on an exception, but never commits (backend-agent-rules B4).

Core declares the two session types it hands out: ``get_db`` yields exactly ``AsyncSession``
and ``WorkerDatabase.session()`` yields exactly ``Session``, never a subclass.
``is_core_session`` is the one place that decides whether an object is such a session.
"""

import sqlite3
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any, Literal, LiteralString

from fastapi import Request
from sqlalchemy import BindParameter, DateTime, Engine, MetaData, event, literal, text
from sqlalchemy import create_engine as create_sqlalchemy_engine
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.postgresql.dml import Insert as PostgreSQLInsert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.dialects.sqlite.dml import Insert as SQLiteInsert
from sqlalchemy.engine import Dialect
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase, Session
from sqlalchemy.types import TypeDecorator

from app.core.config import DatabaseSettings

__all__ = [
    "NAMING_CONVENTION",
    "POSTGRES_CONNECT_TIMEOUT_SECONDS",
    "SQLITE_BUSY_TIMEOUT_SECONDS",
    "SQLITE_WAL_SIZE_LIMIT_BYTES",
    "Base",
    "UtcDateTime",
    "bulk_write",
    "constant",
    "create_engine",
    "create_sessionmaker",
    "create_sync_engine",
    "dialect_insert",
    "get_db",
    "is_core_session",
    "is_write_conflict",
    "read_snapshot",
]

NAMING_CONVENTION: dict[str, str] = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}
"""Constraint naming rules shared by SQLite and PostgreSQL.

Fixed names let batch-mode migrations find a constraint again when SQLite
rebuilds a table (backend-agent-rules B6).
"""

POSTGRES_CONNECT_TIMEOUT_SECONDS = 5
"""Seconds asyncpg (API) and psycopg2 (worker) wait for a connection before failing.

The health check also bounds its whole query by it (``HealthService.check``).
"""

SQLITE_BUSY_TIMEOUT_SECONDS = 60
"""Seconds any SQLite connection, async or sync, waits for another writer before failing.

The largest dataset import holds the write lock for less than this. Only writers wait for
each other: the file is in WAL mode (``_configure_sqlite``).
"""

SQLITE_WAL_SIZE_LIMIT_BYTES = 64 * 1024 * 1024
"""The size the ``-wal`` file is cut down to once its content is in the database file.

Without it the file keeps the size of the largest transaction there ever was.
"""


def _is_sqlite_busy(error: BaseException | None) -> bool:
    """Return whether the SQLite driver reports a lock, any extended code of it included."""
    code = getattr(error, "sqlite_errorcode", None)
    return isinstance(code, int) and (code & 0xFF) in {sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED}


def is_write_conflict(exc: BaseException) -> bool:
    """Return whether a valid connection rejected a write because of concurrency.

    Args:
        exc: The exception raised while flushing or committing a transaction.

    Returns:
        ``True`` for SQLite busy or locked errors and PostgreSQL serialization,
        deadlock or lock-unavailable errors; otherwise ``False``.
    """
    if not isinstance(exc, DBAPIError) or exc.connection_invalidated:
        return False
    if _is_sqlite_busy(exc.orig):
        return True
    sqlstate = getattr(exc.orig, "sqlstate", None)
    if sqlstate is None:
        sqlstate = getattr(exc.orig, "pgcode", None)
    return sqlstate in {"40001", "40P01", "55P03"}


def is_core_session(session: object, kind: Literal["request", "worker"]) -> bool:
    """Return whether ``session`` is exactly the kind of session core hands out.

    Core's session contract: the request session ``get_db`` yields is exactly
    ``AsyncSession``, and the worker session ``WorkerDatabase.session()`` yields is exactly
    ``Session``; neither is a generated subclass. The check compares the exact type, so a
    proxy around a real session, a subclass instance or any other object is refused. Callers
    that must only trust core's sessions call this instead of comparing types themselves.

    Args:
        session: The object to check.
        kind: ``"request"`` for the API request session, ``"worker"`` for the worker session.

    Returns:
        ``True`` only when the type of ``session`` is exactly the one core hands out for
        ``kind``. Never raises and performs no I/O.
    """
    if kind == "request":
        return type(session) is AsyncSession
    if kind == "worker":
        return type(session) is Session
    return False


class Base(DeclarativeBase):
    """Declarative base of every ORM model; its metadata carries ``NAMING_CONVENTION``."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def dialect_insert(
    session: Session | AsyncSession, model: type[Base]
) -> SQLiteInsert | PostgreSQLInsert:
    """Return the bound dialect's native ``INSERT`` of ``model``, which supports ``ON CONFLICT``.

    Args:
        session: The sync or async session whose bound dialect selects the statement.
        model: The mapped class to insert into.

    Raises:
        RuntimeError: The session uses a database tier unsupported by the app.
    """
    dialect = session.get_bind().dialect.name
    if dialect == "sqlite":
        return sqlite_insert(model)
    if dialect == "postgresql":
        return postgresql_insert(model)
    raise RuntimeError("unsupported_database")


def constant(value: LiteralString) -> BindParameter[str]:
    """Return a word of ours that is written into the statement instead of sent as a parameter.

    The condition of a partial index has to be written so. PostgreSQL may keep one plan for all
    values of a prepared statement, and that plan cannot use an index whose condition depends on a
    parameter: it reads the whole table instead, for every row that is looked up.

    Args:
        value: A word the program spells out, never one that came from outside.
    """
    return literal(value, literal_execute=True)


class UtcDateTime(TypeDecorator[datetime]):
    """A ``timestamptz`` column that only stores and returns UTC.

    Binding a naive ``datetime`` raises ``ValueError``, so no local time can slip
    in. Aware values are converted to UTC. PostgreSQL stores them as
    ``timestamptz``; SQLite has no time zone, so the UTC value is written without
    an offset in SQLAlchemy's fixed ``YYYY-MM-DD HH:MM:SS.ffffff`` text form, which
    keeps text comparison (CHECK constraints, ``ORDER BY``) in time order. Every
    value read back is an aware ``datetime`` in UTC on both tiers.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Convert an aware value to UTC, dropping the offset on SQLite.

        Raises:
            ValueError: ``value`` is a naive ``datetime``.
        """
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("UtcDateTime only accepts timezone-aware datetimes")
        utc = value.astimezone(UTC)
        if dialect.name == "sqlite":
            return utc.replace(tzinfo=None)
        return utc

    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Return the stored value as an aware ``datetime`` in UTC."""
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)


def _configure_sqlite(dbapi_connection: Any, _connection_record: Any) -> None:
    """Turn on foreign keys and WAL for each new SQLite connection.

    In WAL mode a reader never waits for a writer. The mode is kept in the file: the first
    connection to a new or an older file changes it, and for every later one the statement
    does nothing. Changing it needs the file for a moment, so when another connection has it
    this one goes on in the old mode, which works too, and the next new connection tries
    again. The size limit belongs to the connection and is set on each.
    """
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute(f"PRAGMA journal_size_limit={SQLITE_WAL_SIZE_LIMIT_BYTES}")
        try:
            cursor.execute("PRAGMA journal_mode=WAL")
        except sqlite3.OperationalError as error:
            if not _is_sqlite_busy(error):
                raise
    finally:
        cursor.close()


def create_engine(
    settings: DatabaseSettings, *, busy_timeout_seconds: float = SQLITE_BUSY_TIMEOUT_SECONDS
) -> AsyncEngine:
    """Create the async engine for the tier that ``settings`` selects.

    Lite tier: creates the parent directory of ``SQLITE_PATH``, waits up to
    ``busy_timeout_seconds`` for another writer, enables ``PRAGMA foreign_keys`` on every
    connection and keeps the file in WAL mode. Production tier: bounds the connection
    attempt with ``POSTGRES_CONNECT_TIMEOUT_SECONDS`` and pings pooled
    connections before use so a restarted database does not fail the first request.
    Both tiers set ``hide_parameters`` so bound values never appear in a
    ``DBAPIError`` message or in SQL echo logs.

    Args:
        settings: The validated database settings.
        busy_timeout_seconds: Lite tier only: how long a connection waits for a writer's
            lock; ``SQLITE_BUSY_TIMEOUT_SECONDS`` unless a test bounds it.

    Returns:
        A new engine; the caller owns it and must ``dispose()`` it.
    """
    url = settings.async_database_url()
    if settings.is_lite():
        settings.sqlite_path.parent.mkdir(parents=True, exist_ok=True)
        engine = create_async_engine(
            url, connect_args={"timeout": busy_timeout_seconds}, hide_parameters=True
        )
        event.listen(engine.sync_engine, "connect", _configure_sqlite)
        return engine
    return create_async_engine(
        url,
        connect_args={"timeout": POSTGRES_CONNECT_TIMEOUT_SECONDS},
        pool_pre_ping=True,
        hide_parameters=True,
    )


def create_sync_engine(
    settings: DatabaseSettings, *, busy_timeout_seconds: float = SQLITE_BUSY_TIMEOUT_SECONDS
) -> Engine:
    """Create the worker's sync engine for the tier that ``settings`` selects.

    The URL is ``settings.sync_database_url()``. Lite tier: creates the parent directory of
    ``SQLITE_PATH``, waits up to ``busy_timeout_seconds`` for another writer, enables
    ``PRAGMA foreign_keys`` on every connection and keeps the file in WAL mode, like the
    async engine. Production tier (psycopg2): bounds the connection attempt with
    ``POSTGRES_CONNECT_TIMEOUT_SECONDS`` and pings pooled connections before use. Both tiers
    set ``hide_parameters`` so bound values never appear in an error or a log.

    Args:
        settings: The validated database settings.
        busy_timeout_seconds: Lite tier only: how long a connection waits for another
            process's write lock; ``SQLITE_BUSY_TIMEOUT_SECONDS`` unless a test bounds it.

    Returns:
        A new engine; the caller owns it and must ``dispose()`` it. No connection is opened.
    """
    url = settings.sync_database_url()
    if settings.is_lite():
        settings.sqlite_path.parent.mkdir(parents=True, exist_ok=True)
        engine = create_sqlalchemy_engine(
            url, connect_args={"timeout": busy_timeout_seconds}, hide_parameters=True
        )
        event.listen(engine, "connect", _configure_sqlite)
        return engine
    return create_sqlalchemy_engine(
        url,
        connect_args={"connect_timeout": POSTGRES_CONNECT_TIMEOUT_SECONDS},
        pool_pre_ping=True,
        hide_parameters=True,
    )


def create_sessionmaker(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    """Create the request-session factory bound to ``engine``.

    ``expire_on_commit`` is off so objects a service has committed stay readable
    while the response is built.
    """
    return async_sessionmaker(engine, expire_on_commit=False)


async def _has_written(session: AsyncSession) -> bool:
    """Return whether rolling ``session`` back would lose a write, sent or not."""
    if session.new or session.dirty or session.deleted:
        return True
    if not session.in_transaction():
        return False
    connection = await session.connection()
    if connection.dialect.name == "sqlite":
        # The driver starts a transaction for the first write and never for a SELECT.
        driver = (await connection.get_raw_connection()).driver_connection
        return bool(getattr(driver, "in_transaction", True))
    # PostgreSQL gives a transaction its number with the first write.
    return await session.scalar(text("SELECT pg_current_xact_id_if_assigned()::text")) is not None


_READ_ONLY = (("PRAGMA query_only = ON", "PRAGMA query_only = OFF"),)
_BULK_WRITE = (
    ("PRAGMA temp_store = MEMORY", "PRAGMA temp_store = DEFAULT"),
    ("PRAGMA cache_size = -16000", "PRAGMA cache_size = -2000"),
)
"""16 MB of cache instead of SQLite's own default of 2 MB."""


@asynccontextmanager
async def _sqlite_settings(
    connection: AsyncConnection, settings: tuple[tuple[str, str], ...]
) -> AsyncIterator[None]:
    """Hold settings of a SQLite connection inside the block; each comes with its opposite.

    They outlive a rollback, so the connection only goes back to the pool once they were
    turned off again. When turning one on or off fails or is cancelled, whether the driver
    ran it is unknown, and the connection is thrown away instead.
    """
    opened = False
    try:
        for turn_on, _ in settings:
            await connection.exec_driver_sql(turn_on)
        opened = True
        yield
    finally:
        restored = False
        try:
            # SQLAlchemy has already thrown it away when a statement was cancelled.
            if opened and not connection.invalidated:
                for _, turn_off in settings:
                    await connection.exec_driver_sql(turn_off)
                restored = True
        finally:
            if not restored and not connection.invalidated:
                await connection.invalidate()


@asynccontextmanager
async def read_snapshot(session: AsyncSession) -> AsyncIterator[None]:
    """Read several statements from one state of the database; for a service that only reads.

    Without it each ``SELECT`` sees what was committed when it started, so a change committed
    between two of them is half seen. It ends the transaction the request's earlier reads
    left open and starts a read-only one whose reads all see the same state:
    ``REPEATABLE READ READ ONLY`` on PostgreSQL, and on SQLite ``PRAGMA query_only`` with an
    explicit ``BEGIN``, because the driver starts none for a ``SELECT``. It locks no row.
    Writers are not affected on either tier, but the database keeps what they replace until
    the block ends, so nothing slow belongs in it.

    Args:
        session: The request's session. Its transaction is rolled back on entry and on exit.

    Yields:
        Nothing; read through ``session`` inside the block.

    Raises:
        RuntimeError: The session has written in this transaction or holds objects to
            write, which the rollback would lose. Nothing was rolled back: the caller can
            still commit. A programming error, not a refusal for the user.
        sqlalchemy.exc.DBAPIError: Something was written inside the block; the database
            refused it. An object only added to the session is sent, and refused, on exit.
    """
    if await _has_written(session):
        raise RuntimeError(
            "read_snapshot: the session has written in this transaction; commit first or "
            "read without a snapshot"
        )
    await session.rollback()
    try:
        if session.get_bind().dialect.name == "sqlite":
            connection = await session.connection()
            async with _sqlite_settings(connection, _READ_ONLY):
                await connection.exec_driver_sql("BEGIN")
                yield
                await session.flush()
        else:
            await session.connection(
                execution_options={
                    "isolation_level": "REPEATABLE READ",
                    "postgresql_readonly": True,
                }
            )
            yield
            await session.flush()
    finally:
        await session.rollback()


@asynccontextmanager
async def bulk_write(session: AsyncSession) -> AsyncIterator[None]:
    """Write very many rows with less work for the disk; opens and ends no transaction.

    Enter it before the first write of the transaction and leave it before the commit. The
    tables of a sealed dataset have triggers, so SQLite keeps an undo journal per row and
    writes it to a temporary file; here it stays in memory, as big as one statement's changes
    to existing pages. Statements must therefore write a row each: one that copies or changes
    a whole dataset would need memory for all of it. PostgreSQL needs nothing of this.

    Args:
        session: The session that writes; it must not have written in this transaction yet.

    Yields:
        Nothing; write through ``session`` inside the block.

    Raises:
        sqlalchemy.exc.DBAPIError: The database refused a setting.
    """
    if session.get_bind().dialect.name != "sqlite":
        yield
        return
    async with _sqlite_settings(await session.connection(), _BULK_WRITE):
        yield


async def get_db(request: Request) -> AsyncIterator[AsyncSession]:
    """FastAPI dependency yielding one ``AsyncSession`` per request.

    The session comes from ``request.app.state.sessionmaker``, which the
    application lifespan sets. On an exception the session is rolled back and the
    exception re-raised; the session is closed either way. It never commits:
    the service that owns the transaction does.

    Args:
        request: The current request.

    Yields:
        The request's session.
    """
    sessionmaker: async_sessionmaker[AsyncSession] = request.app.state.sessionmaker
    async with sessionmaker() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise
