"""Unit tests for ``WorkerDatabase``'s lifecycle (worker-db-session design D4, D5).

Spec ``worker-database``: "第一次使用才建立引擎，之後重用", "行程分叉後在子行程重建連線池", the
``dispose()`` half of "從未使用過資料庫的行程結束，以及重複釋放", and the entry's own part of
"工作出錯時放棄未確認的變更並釋放連線後往上丟" (original exception, connection returned, no log
from ``app.`` loggers). A fork is simulated by swapping the process-id source. Every database is a
Lite-tier SQLite file under ``tmp_path``.
"""

import logging
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, text

from app.core.config import DatabaseSettings
from app.core.worker_db import WorkerDatabase


def _settings(tmp_path: Path) -> DatabaseSettings:
    return DatabaseSettings(database_url=None, sqlite_path=tmp_path / "data" / "worker.db")


class _Pid:
    """A replaceable process-id source."""

    def __init__(self, value: int) -> None:
        self.value = value

    def __call__(self) -> int:
        return self.value


def _record_dispose(monkeypatch: pytest.MonkeyPatch, engine: Engine) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []
    original = engine.dispose

    def spy(close: bool = True) -> None:
        calls.append({"close": close})
        original(close=close)

    monkeypatch.setattr(engine, "dispose", spy)
    return calls


def test_building_it_opens_nothing_and_creates_no_directory(tmp_path: Path) -> None:
    database = WorkerDatabase(_settings(tmp_path))

    assert database.engine is None
    assert not (tmp_path / "data").exists()


def test_the_first_session_builds_the_engine_and_later_sessions_reuse_it(tmp_path: Path) -> None:
    database = WorkerDatabase(_settings(tmp_path))
    try:
        with database.session() as first:
            first.execute(text("SELECT 1"))
            engine = database.engine
        with database.session() as second:
            second.execute(text("SELECT 1"))

        assert engine is not None
        assert database.engine is engine
        assert first is not second
        assert engine.pool.checkedout() == 0  # type: ignore[attr-defined]
    finally:
        database.dispose()


def test_sessions_keep_objects_readable_after_commit(tmp_path: Path) -> None:
    database = WorkerDatabase(_settings(tmp_path))
    try:
        with database.session() as db:
            assert db.expire_on_commit is False
    finally:
        database.dispose()


def test_a_new_process_id_rebuilds_the_engine_without_closing_the_inherited_one(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    pid = _Pid(100)
    database = WorkerDatabase(_settings(tmp_path), pid=pid)
    try:
        with database.session() as db:
            db.execute(text("SELECT 1"))
        inherited = database.engine
        assert inherited is not None
        calls = _record_dispose(monkeypatch, inherited)

        pid.value = 200
        with database.session() as db:
            db.execute(text("SELECT 1"))

        assert database.engine is not None
        assert database.engine is not inherited
        assert calls == [{"close": False}]
    finally:
        database.dispose()


def test_dispose_releases_the_engine_and_returns_to_not_built(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = WorkerDatabase(_settings(tmp_path))
    with database.session() as db:
        db.execute(text("SELECT 1"))
    engine = database.engine
    assert engine is not None
    calls = _record_dispose(monkeypatch, engine)

    database.dispose()

    assert database.engine is None
    assert calls == [{"close": True}]


def test_dispose_on_a_never_used_database_and_twice_in_a_row_does_nothing(tmp_path: Path) -> None:
    database = WorkerDatabase(_settings(tmp_path))

    database.dispose()
    database.dispose()

    assert database.engine is None
    assert not (tmp_path / "data").exists()


def test_after_dispose_the_next_session_builds_a_new_engine(tmp_path: Path) -> None:
    database = WorkerDatabase(_settings(tmp_path))
    try:
        with database.session() as db:
            db.execute(text("SELECT 1"))
        first = database.engine
        database.dispose()
        with database.session() as db:
            db.execute(text("SELECT 1"))

        assert database.engine is not None
        assert database.engine is not first
    finally:
        database.dispose()


def test_dispose_in_another_process_leaves_the_inherited_connections_open(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    pid = _Pid(100)
    database = WorkerDatabase(_settings(tmp_path), pid=pid)
    with database.session() as db:
        db.execute(text("SELECT 1"))
    engine = database.engine
    assert engine is not None
    calls = _record_dispose(monkeypatch, engine)

    pid.value = 200
    database.dispose()

    assert database.engine is None
    assert calls == [{"close": False}]
    engine.dispose()


class _TaskFailed(Exception):
    """The error a task raises inside the session."""


def test_an_error_inside_the_session_is_reraised_unchanged_without_a_log(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    database = WorkerDatabase(_settings(tmp_path))
    error = _TaskFailed("boom")
    caplog.set_level(logging.DEBUG)
    try:
        with pytest.raises(_TaskFailed) as excinfo, database.session() as db:
            db.execute(text("SELECT 1"))
            raise error

        assert excinfo.value is error
        assert str(excinfo.value) == "boom"
        assert database.engine is not None
        assert database.engine.pool.checkedout() == 0  # type: ignore[attr-defined]
        assert [r for r in caplog.records if r.name.startswith("app.")] == []
    finally:
        database.dispose()
