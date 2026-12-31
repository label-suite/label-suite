"""Shared fixtures: the test database, the migrated test database and the API client.

The test database is PostgreSQL when ``TEST_DATABASE_URL`` is set and a SQLite
file under ``tmp_path`` otherwise (design D10). ``db_engine`` only provides an
engine; ``migrated_engine`` builds on it and brings the database to head with
``migrate_to_head``, which migrates once per process and gives every new SQLite file a copy.
A test of the migrations themselves takes ``db_engine`` and calls ``run_alembic``, which always
migrates.

Under ``pytest -n`` (pytest-xdist) every worker gets its own PostgreSQL database so
no two processes share one (pytest-xdist design D4). At import time the module
constant ``TEST_DATABASE_URL`` is re-pointed from the configured database
(``BASE_TEST_DATABASE_URL``) to ``<base database>_<worker id>``, so every fixture and
test module that imports it follows without change. ``own_postgres_database`` drops any
leftover of that database, creates it before the worker's first test and drops it after
the last, over an AUTOCOMMIT connection to the base URL; it touches no other database.
A database that cannot be created fails every test of the worker instead of skipping
them. Without ``-n``, or on SQLite, nothing is created and each SQLite test keeps its
own file under ``tmp_path``.

``app`` is the production assembly from ``create_app`` with the test-only probe
router added under the same ``/api/v1`` parent router; ``client`` runs its
lifespan and talks to it through ``httpx.ASGITransport`` (design D8).

``create_app`` configures process-wide logging, so ``restore_logging`` puts the
root logger and the uvicorn and database loggers back after every test, and
``capture_logs`` re-points this repository's root handler at an in-memory stream
so a test can assert on the real one-line ``key=value`` output
(request-access-log design D6, §Risks item 1).
"""

import io
import logging
import os
import secrets
import shutil
import tempfile
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import ExitStack
from functools import cache
from pathlib import Path

import httpx
import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy import Connection, inspect, make_url, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import DatabaseSettings, Settings
from app.core.db import create_engine, create_sync_engine
from app.core.log_config import configure_logging, is_repo_handler
from app.core.passwords import set_hashing_parameters
from app.main import create_api_router, create_app
from tests.probe import probe_router
from tests.support.database import owned_worker_database, worker_database_url
from tests.support.hashing import LOW_COST_HASHING
from tests.support.lockout import FakeLoginFailureStore
from tests.support.mail import CLOSED_PORT_REDIS_URL
from tests.support.time_limit import (  # noqa: F401  # hooks: pytest finds them by name here
    pytest_exception_interact,
    pytest_runtest_protocol,
)

BASE_TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL") or None
"""``TEST_DATABASE_URL`` as configured; under ``-n`` only ``own_postgres_database`` uses it."""

XDIST_WORKER_ID = os.environ.get("PYTEST_XDIST_WORKER") or None
"""This process's xdist worker id (``gw0``, ``gw1``...); ``None`` when the run is not parallel."""

TEST_DATABASE_URL = (
    None
    if BASE_TEST_DATABASE_URL is None
    else worker_database_url(BASE_TEST_DATABASE_URL, XDIST_WORKER_ID)
)
"""The PostgreSQL database this process's tests use, or ``None`` for SQLite."""

_CONFIGURED_LOGGERS = (
    "uvicorn",
    "uvicorn.access",
    "sqlalchemy",
    "aiosqlite",
    "asyncpg",
    "httpx",
    "httpcore",
)
"""The named loggers ``configure_logging`` changes besides the root logger."""


@pytest.fixture(autouse=True)
def restore_logging() -> Iterator[None]:
    """Undo ``configure_logging`` after each test.

    Only the handler ``configure_logging`` marks is removed from the root logger:
    pytest swaps its own capture handlers per test phase, so restoring a
    snapshot of the root handler list would leave a stale pytest handler behind.
    """
    root = logging.getLogger()
    root_level = root.level
    saved = {
        name: (logger.level, list(logger.handlers), logger.propagate)
        for name in _CONFIGURED_LOGGERS
        for logger in [logging.getLogger(name)]
    }
    try:
        yield
    finally:
        for handler in [h for h in root.handlers if is_repo_handler(h)]:
            root.removeHandler(handler)
        root.setLevel(root_level)
        for name, (level, handlers, propagate) in saved.items():
            logger = logging.getLogger(name)
            logger.setLevel(level)
            logger.handlers[:] = handlers
            logger.propagate = propagate


@pytest.fixture
def capture_logs() -> Callable[[Settings], io.StringIO]:
    """Return a function that re-runs ``configure_logging`` writing to a new buffer.

    Call it after ``create_app`` (which configures logging to stderr); the
    returned ``StringIO`` then receives exactly what this repository's root
    handler writes, formatted by ``KeyValueFormatter``.
    """

    def capture(settings: Settings) -> io.StringIO:
        buffer = io.StringIO()
        configure_logging(settings, stream=buffer)
        return buffer

    return capture


def _admin_engine_settings(base_url: str, tmp_path: Path) -> DatabaseSettings:
    return DatabaseSettings(database_url=base_url, sqlite_path=tmp_path / "unused.db")


@pytest.fixture(scope="session", autouse=True)
def low_cost_password_hashing() -> Iterator[None]:
    """Hash and verify passwords with the cheapest argon2 parameters for the whole process.

    Production never calls ``set_hashing_parameters``; each pytest-xdist worker is its own
    process and applies this once (test-argon2-params D2). The library defaults return at
    the end of the session.
    """
    set_hashing_parameters(LOW_COST_HASHING)
    yield
    set_hashing_parameters(None)


@pytest.fixture(scope="session", autouse=True)
def own_postgres_database(tmp_path_factory: pytest.TempPathFactory) -> Iterator[None]:
    """Create this xdist worker's PostgreSQL database for the session and drop it after.

    No other fixture may have this name: one in a test module would replace this one there,
    and a worker that starts with that module would have no database
    (``tests/lint/test_autouse_fixture_names.py``).

    Does nothing on SQLite or without ``-n``. Otherwise it connects to
    ``BASE_TEST_DATABASE_URL`` with AUTOCOMMIT and runs ``owned_worker_database``: it holds
    an advisory lock keyed on the name for the whole session, so two runs never own the same
    name; with the lock, a leftover is dropped only when it carries this suite's marker
    comment, the new database gets the marker, and the database this session created is
    dropped at the end before the lock is released. The name comes from
    ``worker_database_url``, which only yields ``<base>_gw<digits>`` names of letters,
    digits and underscores.

    Raises:
        RuntimeError: Another run holds the name's lock, the name is taken by an unmarked
            database, or the database cannot be created (for example the account lacks
            ``CREATEDB``); every test of this worker then errors instead of skipping.
    """
    if BASE_TEST_DATABASE_URL is None or TEST_DATABASE_URL is None or XDIST_WORKER_ID is None:
        yield
        return
    name = make_url(TEST_DATABASE_URL).database
    assert name is not None
    settings = _admin_engine_settings(BASE_TEST_DATABASE_URL, tmp_path_factory.mktemp("admin"))
    engine = create_sync_engine(settings).execution_options(isolation_level="AUTOCOMMIT")
    try:
        with ExitStack() as owned:
            try:
                owned.enter_context(owned_worker_database(engine, name))
            except DBAPIError as error:
                raise RuntimeError(
                    f"cannot create the per-worker test database {name!r} for xdist worker "
                    f"{XDIST_WORKER_ID}: {error}; the TEST_DATABASE_URL account needs CREATEDB"
                ) from error
            yield
    finally:
        engine.dispose()


def make_test_database_settings(tmp_path: Path) -> DatabaseSettings:
    """Return database settings for the selected test database.

    Explicit keyword arguments override any ``DATABASE_URL`` or ``SQLITE_PATH``
    in the developer's environment, so only ``TEST_DATABASE_URL`` decides the tier.
    """
    return DatabaseSettings(database_url=TEST_DATABASE_URL, sqlite_path=tmp_path / "test.db")


@pytest.fixture
async def db_engine(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield an async engine on the test database without running migrations."""
    engine = create_engine(make_test_database_settings(tmp_path))
    try:
        yield engine
    finally:
        await engine.dispose()


BACKEND_DIR = Path(__file__).resolve().parent.parent
ALEMBIC_INI = BACKEND_DIR / "alembic.ini"


_EMPTY_STORAGE = tempfile.TemporaryDirectory(prefix="label-suite-no-uploads-")
"""A private storage root without a file, removed when the process ends."""


def alembic_config(
    connection: Connection | None = None, *, upload_storage_root: Path | None = None
) -> Config:
    """Return an Alembic config for ``backend/alembic.ini``.

    Args:
        connection: When given, ``env.py`` migrates over this connection instead
            of building its own engine from ``DatabaseSettings``.
        upload_storage_root: The storage the downgrade of the export tables looks at; an empty
            one when omitted, never the developer's.
    """
    config = Config(ALEMBIC_INI)
    # Keep pytest's logging intact; env.py would otherwise apply alembic.ini's loggers.
    config.attributes["configure_logging"] = False
    config.attributes["upload_storage_root"] = upload_storage_root or Path(_EMPTY_STORAGE.name)
    if connection is not None:
        config.attributes["connection"] = connection
    return config


def _run_alembic(connection: Connection, action: str, revision: str) -> None:
    config = alembic_config(connection)
    if action == "upgrade":
        command.upgrade(config, revision)
    else:
        command.downgrade(config, revision)


async def run_alembic(engine: AsyncEngine, action: str, revision: str) -> None:
    """Run ``alembic upgrade`` or ``alembic downgrade`` on ``engine`` and commit."""
    async with engine.begin() as conn:
        await conn.run_sync(_run_alembic, action, revision)


_HEAD_FILE_DIRECTORY = tempfile.TemporaryDirectory(prefix="label-suite-head-")
"""Where this process keeps the SQLite file it migrated, removed when the process ends."""


@cache
def _head_revision() -> str | None:
    return ScriptDirectory.from_config(alembic_config()).get_current_head()


@cache
def _head_file() -> Path:
    """Return a SQLite file at head that nothing has open, migrating it on the first call.

    It is copied only after its connection is closed: the migrations commit at the very end, and
    closing the last connection moves everything from the ``-wal`` file into the file itself.
    """
    path = Path(_HEAD_FILE_DIRECTORY.name) / "head.db"
    engine = create_sync_engine(DatabaseSettings(database_url=None, sqlite_path=path))
    try:
        with engine.begin() as connection:
            _run_alembic(connection, "upgrade", "head")
    finally:
        engine.dispose()
    assert not path.with_name(f"{path.name}-wal").exists()
    return path


def _is_at_head(connection: Connection) -> bool:
    if not inspect(connection).has_table("alembic_version"):
        return False
    versions = connection.execute(text("SELECT version_num FROM alembic_version")).scalars()
    return list(versions) == [_head_revision()]


def _copy_head_file(engine: AsyncEngine) -> bool:
    """Give a SQLite engine whose file does not exist yet a copy; return whether it did."""
    if engine.dialect.name != "sqlite":
        return False
    assert engine.url.database is not None
    path = Path(engine.url.database)
    if path.exists():
        return False
    shutil.copyfile(_head_file(), path)
    return True


async def migrate_to_head(engine: AsyncEngine) -> None:
    """Bring the database of ``engine`` to head, migrating only when nothing else will do.

    A SQLite file that does not exist yet becomes a copy of this process's migrated file, and a
    database at head is left as it is. Anything else, such as a new PostgreSQL database or one a
    migration test left at another revision, runs ``alembic upgrade head``.
    ``tests/integration/test_database_at_head.py`` proves a copy is what the migrations make.
    """
    if _copy_head_file(engine):
        return
    async with engine.connect() as conn:
        if await conn.run_sync(_is_at_head):
            return
    await run_alembic(engine, "upgrade", "head")


@pytest.fixture
async def migrated_engine(db_engine: AsyncEngine) -> AsyncEngine:
    """Return the test database engine at head (``migrate_to_head``)."""
    await migrate_to_head(db_engine)
    return db_engine


ALLOWED_ORIGIN = "http://localhost:5173"

TEST_DATASET_DIGEST_KEY = secrets.token_urlsafe(48)
"""A per-run ``DATASET_DIGEST_KEY`` for the harness, required on the production tier."""

TEST_AUTH_SECRET = secrets.token_urlsafe(48)
"""A per-run ``AUTH_SECRET`` for the harness, generated so no secret is written down
(Hard Rule 8); the production tier refuses to start without one."""


def make_test_settings(tmp_path: Path) -> Settings:
    """Return full app settings on the selected test database.

    Every field is passed explicitly so nothing in the developer's environment
    leaks in. ``AUTH_SECRET`` is set on both tiers, so neither run writes the
    Lite-tier secret file. ``REDIS_URL`` is ``CLOSED_PORT_REDIS_URL``, an address with
    no server: a test app that keeps a real store gets the "store unavailable" path
    instead of writing counts into a Redis that happens to listen on the default port.
    """
    return Settings(
        cors_allowed_origins=[ALLOWED_ORIGIN],
        upload_storage_root=tmp_path / "uploads",
        cors_allow_credentials=True,
        api_docs_enabled=True,
        database_url=TEST_DATABASE_URL,
        sqlite_path=tmp_path / "test.db",
        auth_secret=SecretStr(TEST_AUTH_SECRET),
        dataset_digest_key=SecretStr(TEST_DATASET_DIGEST_KEY),
        redis_url=CLOSED_PORT_REDIS_URL,
        resend_api_key=None,
        mail_from=None,
        resend_api_base_url=None,
        celery_task_always_eager=False,
        public_base_url=None,
    )


@pytest.fixture
def app(tmp_path: Path) -> FastAPI:
    """Return ``create_app(test settings)`` with the probe router under ``/api/v1``.

    One ``FakeLoginFailureStore`` serves as the sign-in failure store, the
    current-password attempt store and the Email-change count store, the same shape as
    production: no test app may reach a real Redis, where counts would pile up across
    tests (design D6, system-design D10).
    """
    application = create_app(make_test_settings(tmp_path))
    store = FakeLoginFailureStore()
    application.state.login_failure_store = store
    application.state.reauth_attempt_store = store
    application.state.email_change_limit_store = store
    api = create_api_router()
    api.include_router(probe_router)
    application.include_router(api)
    return application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """Yield an HTTP client for ``app`` with its lifespan running."""
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
            yield http
