"""Google and registration fixtures for account integration tests.

``google_client`` serves the production app with Google configured, and ``google``
puts ``FakeGoogle`` at the network boundary. ``registration_client`` serves the
production app with mail configured, and ``publish`` records queued mail. These
apps use a single fake store for all three counters, so no count reaches Redis.
"""

import secrets
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncEngine

from app.main import create_app
from tests.conftest import make_test_settings
from tests.support.google_oidc import CLIENT_ID, REDIRECT_URI, FakeGoogle
from tests.support.lockout import FakeLoginFailureStore
from tests.support.mail import PublishSpy
from tests.support.registration import mail_settings, serve


def _use_fake_stores(app: FastAPI) -> None:
    """Give ``app`` one ``FakeLoginFailureStore`` for all three counts, as in production."""
    store = FakeLoginFailureStore()
    app.state.login_failure_store = store
    app.state.reauth_attempt_store = store
    app.state.email_change_limit_store = store


@pytest.fixture
def google_app(tmp_path: Path, migrated_engine: AsyncEngine) -> FastAPI:
    """The production app with Google configured; a test reads its fake store from here."""
    settings = make_test_settings(tmp_path).model_copy(
        update={
            "google_client_id": CLIENT_ID,
            "google_client_secret": SecretStr(secrets.token_urlsafe(24)),
            "google_redirect_uri": REDIRECT_URI,
        }
    )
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
