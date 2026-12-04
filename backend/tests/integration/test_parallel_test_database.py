"""Integration test for the per-worker PostgreSQL database (pytest-xdist design D4).

Under ``pytest -n`` each worker must run on ``<base database>_<worker id>``, created for it by
``tests/conftest.py``; without ``-n`` the run uses the database ``TEST_DATABASE_URL`` names.
The expected name is derived here from the raw environment, not from ``tests.conftest``, so
the test does not just repeat the value under test. SQLite runs skip it at collection time.
"""

import os
import secrets
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
from sqlalchemy import Connection, Engine, make_url, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import DatabaseSettings
from app.core.db import create_sync_engine
from tests.conftest import BASE_TEST_DATABASE_URL, TEST_DATABASE_URL
from tests.support.database import (
    WORKER_DATABASE_MARKER,
    owned_worker_database,
    worker_database_name,
)

pytestmark = pytest.mark.integration

requires_postgres = pytest.mark.skipif(
    TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"
)


def _expected_database() -> str:
    base = make_url(os.environ["TEST_DATABASE_URL"]).database
    assert base
    worker = os.environ.get("PYTEST_XDIST_WORKER")
    return base if worker is None else f"{base}_{worker}"


@pytest.mark.postgres
@requires_postgres
async def test_tests_connect_to_this_workers_own_database(db_engine: AsyncEngine) -> None:
    async with db_engine.connect() as connection:
        current = (await connection.execute(text("SELECT current_database()"))).scalar_one()

    assert current == _expected_database()


@pytest.mark.postgres
@requires_postgres
async def test_a_parallel_worker_never_uses_the_base_database(db_engine: AsyncEngine) -> None:
    base = make_url(os.environ["TEST_DATABASE_URL"]).database
    worker = os.environ.get("PYTEST_XDIST_WORKER")

    async with db_engine.connect() as connection:
        current = (await connection.execute(text("SELECT current_database()"))).scalar_one()

    if worker is None:
        assert current == base
    else:
        assert current != base
        assert current.endswith(f"_{worker}")


# --- ownership of the per-worker database (review of #939) -----------------------------
#
# ``owned_worker_database`` is what the session fixture runs. Each test below uses its own
# randomly numbered ``<base>_gw<n>`` name, so it never touches the database the running
# worker itself uses, and cleans up only databases it created.


def _admin_engine(tmp_path: Path) -> Engine:
    assert BASE_TEST_DATABASE_URL is not None
    settings = DatabaseSettings(database_url=BASE_TEST_DATABASE_URL, sqlite_path=tmp_path / "x.db")
    return create_sync_engine(settings).execution_options(isolation_level="AUTOCOMMIT")


def _engine_on(name: str, tmp_path: Path) -> Engine:
    assert BASE_TEST_DATABASE_URL is not None
    url = make_url(BASE_TEST_DATABASE_URL).set(database=name).render_as_string(hide_password=False)
    return create_sync_engine(DatabaseSettings(database_url=url, sqlite_path=tmp_path / "y.db"))


def _scratch_name() -> str:
    base = make_url(os.environ["TEST_DATABASE_URL"]).database
    assert base
    return worker_database_name(base, f"gw{900_000 + secrets.randbelow(10**8)}")


def _exists(admin: Engine, name: str) -> bool:
    with admin.connect() as connection:
        found = connection.execute(
            text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": name}
        )
        return found.first() is not None


def _comment(admin: Engine, name: str) -> str | None:
    with admin.connect() as connection:
        query = "SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = :n"
        value: str | None = connection.execute(text(query), {"n": name}).scalar_one()
        return value


def _tables(name: str, tmp_path: Path) -> set[str]:
    engine = _engine_on(name, tmp_path)
    try:
        with engine.connect() as connection:
            rows = connection.execute(
                text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
            )
            return {str(row[0]) for row in rows}
    finally:
        engine.dispose()


@contextmanager
def _scratch_database(tmp_path: Path, *, comment: str | None) -> Iterator[tuple[Engine, str]]:
    """Create a database this test owns, optionally commented, with one table; drop it after."""
    admin = _admin_engine(tmp_path)
    name = _scratch_name()
    try:
        with admin.connect() as connection:
            connection.execute(text(f'CREATE DATABASE "{name}"'))
            if comment is not None:
                connection.execute(text(f"COMMENT ON DATABASE \"{name}\" IS '{comment}'"))
        engine = _engine_on(name, tmp_path)
        try:
            with engine.begin() as connection:
                connection.execute(text("CREATE TABLE leftover (x int)"))
        finally:
            engine.dispose()
        yield admin, name
    finally:
        with admin.connect() as connection:
            connection.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()


@pytest.mark.postgres
@requires_postgres
def test_a_created_worker_database_carries_the_marker_and_is_dropped_after(
    tmp_path: Path,
) -> None:
    admin = _admin_engine(tmp_path)
    name = _scratch_name()
    try:
        with owned_worker_database(admin, name):
            assert _comment(admin, name) == WORKER_DATABASE_MARKER
            assert _tables(name, tmp_path) == set()
        assert not _exists(admin, name)
    finally:
        admin.dispose()


@pytest.mark.postgres
@requires_postgres
def test_an_unmarked_database_with_the_same_name_is_kept_and_the_run_fails(
    tmp_path: Path,
) -> None:
    with _scratch_database(tmp_path, comment=None) as (admin, name):
        with pytest.raises(RuntimeError) as error:
            with owned_worker_database(admin, name):
                pytest.fail("the body must not run on a database this run does not own")

        assert repr(name) in str(error.value)
        assert "not marked" in str(error.value)
        assert _exists(admin, name)
        assert _tables(name, tmp_path) == {"leftover"}


@pytest.mark.postgres
@requires_postgres
def test_a_database_with_another_comment_is_kept_and_the_run_fails(tmp_path: Path) -> None:
    with _scratch_database(tmp_path, comment="another project data") as (admin, name):
        with pytest.raises(RuntimeError, match="not marked"):
            with owned_worker_database(admin, name):
                pytest.fail("the body must not run")

        assert _tables(name, tmp_path) == {"leftover"}


@pytest.mark.postgres
@requires_postgres
def test_a_marked_leftover_is_rebuilt_empty(tmp_path: Path) -> None:
    with _scratch_database(tmp_path, comment=WORKER_DATABASE_MARKER) as (admin, name):
        with owned_worker_database(admin, name):
            assert _tables(name, tmp_path) == set()
            assert _comment(admin, name) == WORKER_DATABASE_MARKER

        assert not _exists(admin, name)


@pytest.mark.postgres
@requires_postgres
def test_a_second_owner_fails_while_the_first_holds_the_lock_and_its_database_survives(
    tmp_path: Path,
) -> None:
    first, second = _admin_engine(tmp_path), _admin_engine(tmp_path)
    name = _scratch_name()
    try:
        # The first owner holds no connection to the database itself, only its lock.
        with owned_worker_database(first, name):
            with pytest.raises(RuntimeError) as error:
                with owned_worker_database(second, name):
                    pytest.fail("the body must not run while another run owns the name")

            assert repr(name) in str(error.value)
            assert "another test run is using" in str(error.value)
            assert _exists(first, name)
            assert _comment(first, name) == WORKER_DATABASE_MARKER

        assert not _exists(first, name)
    finally:
        first.dispose()
        second.dispose()


@pytest.mark.postgres
@requires_postgres
def test_the_lock_is_released_so_the_next_owner_gets_the_name(tmp_path: Path) -> None:
    first, second = _admin_engine(tmp_path), _admin_engine(tmp_path)
    name = _scratch_name()
    try:
        with owned_worker_database(first, name):
            pass
        with owned_worker_database(second, name):
            assert _comment(second, name) == WORKER_DATABASE_MARKER
        assert not _exists(second, name)
    finally:
        first.dispose()
        second.dispose()


@pytest.mark.postgres
@requires_postgres
def test_a_stale_marked_leftover_with_a_lingering_session_is_rebuilt(tmp_path: Path) -> None:
    """With the lock held nobody else owns the name, so a session left on it is stale."""
    with _scratch_database(tmp_path, comment=WORKER_DATABASE_MARKER) as (admin, name):
        lingering = _engine_on(name, tmp_path)
        try:
            with lingering.connect():
                with owned_worker_database(admin, name):
                    assert _tables(name, tmp_path) == set()
        finally:
            lingering.dispose()

        assert not _exists(admin, name)


class _MarkFailed(Exception):
    """The failure the injected ``mark`` raises in place of ``COMMENT ON DATABASE``."""


@pytest.mark.postgres
@requires_postgres
def test_a_failed_marker_drops_the_new_database_and_releases_the_lock(tmp_path: Path) -> None:
    def failing_mark(_connection: Connection, _name: str) -> None:
        raise _MarkFailed

    first, second = _admin_engine(tmp_path), _admin_engine(tmp_path)
    name = _scratch_name()
    try:
        with pytest.raises(_MarkFailed):
            with owned_worker_database(first, name, mark=failing_mark):
                pytest.fail("the body must not run on an unmarked database")

        # No unmarked database is left to block the next run, and the lock is free again.
        assert not _exists(first, name)
        with owned_worker_database(second, name):
            assert _comment(second, name) == WORKER_DATABASE_MARKER
    finally:
        first.dispose()
        second.dispose()
