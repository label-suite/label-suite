"""Google, registration and avatar sweep fixtures for account integration tests.

``google_client`` serves the production app with Google configured, and ``google``
puts ``FakeGoogle`` at the network boundary. ``registration_client`` serves the
production app with mail configured, and ``publish`` records queued mail. These
apps use a single fake store for all three counters, so no count reaches Redis.
``sweeps`` runs the profile-avatar orphan sweep on a worker that shares the migrated
test database, over a private storage root under ``tmp_path``. ``audit_db`` is
``account_db`` for tests that write audit records: audit rows cannot be deleted and
restrict deleting the accounts they name, so it resets the audit schema around the test;
``audit_client`` serves the harness app on top of it and stops before the reset on exit;
``mail_client`` does the same for the production app with mail configured, where
``resend`` answers the provider's API at the network boundary and ``publish`` records
queued mail. ``google_mail_client`` serves the production app with both Google and mail
configured on top of ``audit_db``, for changing the linked Google account.
"""

import secrets
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.celery_app import create_celery_app, database_of
from app.core.config import WorkerSettings
from app.main import create_app
from tests.conftest import make_test_database_settings, make_test_settings
from tests.integration.conftest import reset_audit_schema
from tests.support.avatar_sweeps import SweepHarness
from tests.support.google_oidc import CLIENT_ID, REDIRECT_URI, FakeGoogle
from tests.support.lockout import FakeLoginFailureStore
from tests.support.mail import PublishSpy
from tests.support.registration import mail_settings, serve
from tests.support.resend import FakeResend


def _use_fake_stores(app: FastAPI) -> None:
    """Give ``app`` one ``FakeLoginFailureStore`` for all three counts, as in production."""
    store = FakeLoginFailureStore()
    app.state.login_failure_store = store
    app.state.reauth_attempt_store = store
    app.state.email_change_limit_store = store


def _google_values() -> dict[str, object]:
    return {
        "google_client_id": CLIENT_ID,
        "google_client_secret": SecretStr(secrets.token_urlsafe(24)),
        "google_redirect_uri": REDIRECT_URI,
    }


@pytest.fixture
def google_app(tmp_path: Path, migrated_engine: AsyncEngine) -> FastAPI:
    """The production app with Google configured; a test reads its fake store from here."""
    settings = make_test_settings(tmp_path).model_copy(update=_google_values())
    app = create_app(settings)
    _use_fake_stores(app)
    return app


@pytest.fixture
async def google_client(google_app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with google_app.router.lifespan_context(google_app):
        transport = httpx.ASGITransport(app=google_app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
            yield http


@pytest.fixture
def google(monkeypatch: pytest.MonkeyPatch) -> FakeGoogle:
    fake = FakeGoogle()
    fake.install(monkeypatch)
    return fake


@pytest.fixture
def publish(monkeypatch: pytest.MonkeyPatch) -> PublishSpy:
    return PublishSpy().install(monkeypatch)


@pytest.fixture
def registration_app(tmp_path: Path, migrated_engine: AsyncEngine) -> FastAPI:
    app = create_app(mail_settings(tmp_path))
    _use_fake_stores(app)
    return app


@pytest.fixture
async def registration_client(
    registration_app: FastAPI, publish: PublishSpy
) -> AsyncIterator[httpx.AsyncClient]:
    async with serve(registration_app) as http:
        yield http


@pytest.fixture
def sweeps(tmp_path: Path, account_db: AsyncSession) -> Iterator[SweepHarness]:
    """Yield a sweep harness whose worker shares the selected migrated database."""
    database = make_test_database_settings(tmp_path)
    root = tmp_path / "uploads"
    worker = create_celery_app(
        WorkerSettings(
            database_url=database.database_url,
            sqlite_path=database.sqlite_path,
            upload_storage_root=root,
            redis_url="redis://127.0.0.1:1",
        )
    )
    try:
        yield SweepHarness(worker, root)
    finally:
        worker_database = database_of(worker)
        assert worker_database is not None
        worker_database.dispose()


@pytest.fixture
async def audit_db(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Yield a session on the test database with no account rows and no audit rows."""
    await reset_audit_schema(migrated_engine)
    try:
        async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
            yield session
    finally:
        await reset_audit_schema(migrated_engine)


@pytest.fixture
async def audit_client(app: FastAPI, audit_db: AsyncSession) -> AsyncIterator[httpx.AsyncClient]:
    """Yield a client for the harness app; its engine is disposed before ``audit_db`` resets."""
    async with serve(app) as http:
        yield http


@pytest.fixture
def resend(monkeypatch: pytest.MonkeyPatch) -> FakeResend:
    fake = FakeResend()
    fake.install(monkeypatch)
    return fake


@pytest.fixture
def mail_app(tmp_path: Path, migrated_engine: AsyncEngine) -> FastAPI:
    app = create_app(mail_settings(tmp_path))
    _use_fake_stores(app)
    return app


@pytest.fixture
async def mail_client(
    mail_app: FastAPI, audit_db: AsyncSession, publish: PublishSpy, resend: FakeResend
) -> AsyncIterator[httpx.AsyncClient]:
    """Yield a client for the mail-configured app; stopped before ``audit_db`` resets."""
    async with serve(mail_app) as http:
        yield http


@pytest.fixture
def google_mail_app(tmp_path: Path, migrated_engine: AsyncEngine) -> FastAPI:
    """The production app with Google and mail configured; one fake store for the counts."""
    app = create_app(mail_settings(tmp_path, **_google_values()))
    _use_fake_stores(app)
    return app


@pytest.fixture
async def google_mail_client(
    google_mail_app: FastAPI, audit_db: AsyncSession, publish: PublishSpy
) -> AsyncIterator[httpx.AsyncClient]:
    """Yield a client for the Google and mail app; stopped before ``audit_db`` resets."""
    async with serve(google_mail_app) as http:
        yield http
