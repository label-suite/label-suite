"""The Lite tier's database file is in WAL mode, so nobody waits for a writer to read (#1199 Q18).

Every test builds its own file under ``tmp_path``, so the file runs in both database rounds.
An installation from before the change has a file in the old mode (``delete``); it is made
here with the driver alone.
"""

import sqlite3
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from threading import Barrier

import pytest
from sqlalchemy import Engine, text
from sqlalchemy.exc import OperationalError

from app.core.config import DatabaseSettings
from app.core.db import (
    SQLITE_WAL_SIZE_LIMIT_BYTES,
    create_engine,
    create_sync_engine,
    is_write_conflict,
)

pytestmark = pytest.mark.integration

ROW = "x" * 4_000


@pytest.fixture
def path(tmp_path: Path) -> Path:
    """Return the database file, which does not exist yet."""
    return tmp_path / "lite.db"


@pytest.fixture
def connect(path: Path) -> Iterator[Callable[[], Engine]]:
    """Return a function that makes one more engine on the file, as another process would."""
    engines: list[Engine] = []

    def make() -> Engine:
        settings = DatabaseSettings(database_url=None, sqlite_path=path)
        engines.append(create_sync_engine(settings, busy_timeout_seconds=1))
        return engines[-1]

    yield make
    for engine in engines:
        engine.dispose()


def _old_file(path: Path) -> None:
    """Make a file as every version before this change left it, with one row."""
    with closing(sqlite3.connect(path)) as db:
        assert db.execute("PRAGMA journal_mode").fetchone() == ("delete",)
        db.execute("CREATE TABLE note (id INTEGER PRIMARY KEY, body TEXT)")
        db.execute("INSERT INTO note (body) VALUES ('kept')")
        db.commit()


def _mode(path: Path) -> str:
    """Return the mode the file itself is in, seen by a connection that asks for nothing."""
    with closing(sqlite3.connect(path)) as db:
        return str(db.execute("PRAGMA journal_mode").fetchone()[0])


def _count(engine: Engine) -> int:
    with engine.connect() as conn:
        return int(conn.scalar(text("SELECT count(*) FROM note")) or 0)


@pytest.mark.parametrize("old", [False, True], ids=["new file", "existing file"])
async def test_the_first_async_connection_puts_the_file_in_wal_mode(path: Path, old: bool) -> None:
    if old:
        _old_file(path)
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=path))
    try:
        async with engine.connect() as conn:
            assert await conn.scalar(text("PRAGMA journal_mode")) == "wal"
            limit = await conn.scalar(text("PRAGMA journal_size_limit"))
            assert limit == SQLITE_WAL_SIZE_LIMIT_BYTES == 64 * 1024 * 1024
            if old:
                assert await conn.scalar(text("SELECT body FROM note")) == "kept"
    finally:
        await engine.dispose()
    assert _mode(path) == "wal"


@pytest.mark.parametrize("old", [False, True], ids=["new file", "existing file"])
def test_the_first_sync_connection_puts_the_file_in_wal_mode(
    path: Path, connect: Callable[[], Engine], old: bool
) -> None:
    if old:
        _old_file(path)
    with connect().connect() as conn:
        assert conn.scalar(text("PRAGMA journal_mode")) == "wal"
        assert conn.scalar(text("PRAGMA journal_size_limit")) == SQLITE_WAL_SIZE_LIMIT_BYTES
    assert _mode(path) == "wal"


def test_a_reader_is_answered_while_a_large_write_is_open(
    path: Path, connect: Callable[[], Engine]
) -> None:
    """In the old mode a writer whose cache overflowed locks every reader out."""
    _old_file(path)
    with connect().connect() as writer:
        writer.exec_driver_sql("PRAGMA cache_size = 10")
        writer.execute(text("INSERT INTO note (body) VALUES (:body)"), [{"body": ROW}] * 500)

        reader = connect()
        assert _count(reader) == 1

        writer.commit()
        assert _count(reader) == 501


def test_connecting_during_another_write_does_not_fail(
    path: Path, connect: Callable[[], Engine]
) -> None:
    """A program of the old version may be writing while the new one starts."""
    _old_file(path)
    with closing(sqlite3.connect(path, isolation_level=None)) as holder:
        holder.execute("BEGIN IMMEDIATE")
        assert _count(connect()) == 1
        holder.execute("COMMIT")
    assert _count(connect()) == 1
    assert _mode(path) == "wal"


def test_many_first_connections_at_once_all_work(
    tmp_path: Path, path: Path, connect: Callable[[], Engine]
) -> None:
    """The API and the worker of an upgraded installation may start in the same moment."""
    _old_file(path)
    engines = [connect() for _ in range(8)]
    start = Barrier(len(engines))

    def first_use(engine: Engine) -> int:
        start.wait(10)
        return _count(engine)

    with ThreadPoolExecutor(len(engines)) as pool:
        assert list(pool.map(first_use, engines)) == [1] * len(engines)
    assert _mode(path) == "wal"


def test_the_wal_file_shrinks_after_a_large_write(
    path: Path, connect: Callable[[], Engine], monkeypatch: pytest.MonkeyPatch
) -> None:
    """The first write after it cuts the file down; a small limit stands for the real one."""
    monkeypatch.setattr("app.core.db.SQLITE_WAL_SIZE_LIMIT_BYTES", 100_000)
    _old_file(path)
    wal = path.with_name(f"{path.name}-wal")
    with connect().connect() as conn:
        conn.execute(text("INSERT INTO note (body) VALUES (:body)"), [{"body": ROW}] * 2_000)
        conn.commit()
        assert wal.stat().st_size > 5_000_000

        conn.execute(text("INSERT INTO note (body) VALUES ('small')"))
        conn.commit()
        assert wal.stat().st_size <= 100_000


def test_a_write_after_a_read_that_went_stale_is_a_write_conflict(
    path: Path, connect: Callable[[], Engine]
) -> None:
    """Only WAL has this refusal, and waiting does not help: the transaction must start again."""
    _old_file(path)
    with connect().connect() as stale, connect().connect() as other:
        stale.exec_driver_sql("BEGIN")
        assert stale.scalar(text("SELECT count(*) FROM note")) == 1
        other.execute(text("INSERT INTO note (body) VALUES ('theirs')"))
        other.commit()

        with pytest.raises(OperationalError, match="database is locked") as refused:
            stale.execute(text("INSERT INTO note (body) VALUES ('mine')"))

    assert refused.value.orig is not None
    assert vars(refused.value.orig)["sqlite_errorcode"] == sqlite3.SQLITE_BUSY_SNAPSHOT
    assert is_write_conflict(refused.value)
