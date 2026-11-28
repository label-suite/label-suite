"""Start-up behaviour of ``PUBLIC_BASE_URL`` and ``RESEND_API_BASE_URL`` (self-register task 2.2).

Spec ``runtime-config`` "信中連結的對外網址在啟動時驗證" (the start-up scenarios; the link
itself is composed in task 3.2) and "寄信服務位址只在非正式層可覆寫" (the API half; the
worker half is in ``tests/unit/test_worker_assembly.py``); spec ``mail-delivery``
"寄信服務的位址可在非正式層換成替身". Settings come from the environment, the way the
service starts (design D6, D7).
"""

import io
import logging
import subprocess
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI

from app.core.config import ConfigError
from app.mail import DispatchStatus
from app.main import create_app
from tests.conftest import ALLOWED_ORIGIN, TEST_AUTH_SECRET
from tests.integration.uvicorn_process import free_port, scrubbed_env, start_uvicorn
from tests.support.mail import CLOSED_PORT_REDIS_URL, SENDER, sample_message
from tests.support.resend import RESEND_EMAILS_URL, FakeResend

pytestmark = pytest.mark.integration

_ENV = (
    "DATABASE_URL",
    "AUTH_SECRET",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REDIRECT_URI",
    "RESEND_API_KEY",
    "MAIL_FROM",
    "REDIS_URL",
    "CELERY_TASK_ALWAYS_EAGER",
    "LOG_LEVEL",
    "PUBLIC_BASE_URL",
    "RESEND_API_BASE_URL",
)
STUB_BASE = "http://127.0.0.1:18025"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Start from a valid allowed origin, an explicit secret and a Lite file in ``tmp_path``."""
    for name in _ENV:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", ALLOWED_ORIGIN)
    monkeypatch.setenv("SQLITE_PATH", str(tmp_path / "lite.db"))
    monkeypatch.setenv("AUTH_SECRET", TEST_AUTH_SECRET)


def _mail(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("MAIL_FROM", "noreply@example.test")


@asynccontextmanager
async def _serve(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
            yield http


# --- PUBLIC_BASE_URL ------------------------------------------------------------------


def test_mail_without_a_public_base_url_stops_uvicorn(tmp_path: Path) -> None:
    env = scrubbed_env(
        tmp_path,
        ALLOWED_ORIGIN,
        AUTH_SECRET=TEST_AUTH_SECRET,
        RESEND_API_KEY="re_test",
        MAIL_FROM="noreply@example.test",
    )
    server = start_uvicorn("app.main:create_app", free_port(), env)
    try:
        stdout, stderr = server.communicate(timeout=20)
    except subprocess.TimeoutExpired:
        server.kill()
        server.communicate()
        pytest.fail("uvicorn kept running with mail configured and no PUBLIC_BASE_URL")

    output = stdout + stderr
    assert server.returncode != 0
    assert "PUBLIC_BASE_URL" in output
    assert "re_test" not in output
    assert "Application startup complete" not in output


async def test_no_mail_starts_without_a_public_base_url() -> None:
    async with _serve(create_app()) as http:
        response = await http.get("/api/v1/auth-options")

    assert response.status_code == 200
    assert response.json()["data"]["selfRegistrationEnabled"] is False


@pytest.mark.parametrize(
    "value",
    [
        "ftp://CANARY-host.example",
        "https://CANARY-host.example/?a=1",
        "https://CANARY-host.example/#x",
        "https://user:pw@CANARY-host.example",
    ],
)
def test_a_bad_public_base_url_stops_the_service(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    _mail(monkeypatch)
    monkeypatch.setenv("PUBLIC_BASE_URL", value)

    with pytest.raises(ConfigError) as caught:
        create_app()

    assert "PUBLIC_BASE_URL" in str(caught.value)
    assert "CANARY-host" not in str(caught.value)


async def test_mail_with_a_public_base_url_starts_with_self_registration(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _mail(monkeypatch)
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://labels.example.test/suite/")

    app = create_app()
    async with _serve(app) as http:
        response = await http.get("/api/v1/auth-options")

    assert response.json()["data"]["selfRegistrationEnabled"] is True
    assert app.state.settings.public_base_url == "https://labels.example.test/suite"


# --- RESEND_API_BASE_URL --------------------------------------------------------------


def test_the_production_tier_refuses_a_resend_api_base_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:CANARY-pw@db/app")
    monkeypatch.setenv("RESEND_API_BASE_URL", "http://mail-stub:8025")

    with pytest.raises(ConfigError) as caught:
        create_app()

    assert "RESEND_API_BASE_URL" in str(caught.value)
    assert "CANARY-pw" not in str(caught.value)
    assert "mail-stub" not in str(caught.value)


def test_the_lite_tier_starts_with_a_resend_api_base_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("RESEND_API_BASE_URL", "http://127.0.0.1:8025")

    assert create_app().state.settings.resend_base_url() == "http://127.0.0.1:8025"


async def test_mail_goes_to_the_stand_in_address_and_the_log_omits_it(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    capsys: pytest.CaptureFixture[str],
) -> None:
    _mail(monkeypatch)
    monkeypatch.setenv("MAIL_FROM", SENDER)
    monkeypatch.setenv("PUBLIC_BASE_URL", "http://localhost:5173")
    monkeypatch.setenv("RESEND_API_BASE_URL", STUB_BASE)
    monkeypatch.setenv("CELERY_TASK_ALWAYS_EAGER", "true")
    monkeypatch.setenv("REDIS_URL", CLOSED_PORT_REDIS_URL)
    monkeypatch.setenv("LOG_LEVEL", "DEBUG")
    stderr = io.StringIO()
    monkeypatch.setattr(sys, "stderr", stderr)
    stub = FakeResend(f"{STUB_BASE}/emails")
    stub.install(monkeypatch)
    caplog.set_level(logging.DEBUG)

    dispatch = await create_app().state.mail_service.enqueue(sample_message(html="<p>body</p>"))

    assert dispatch.status is DispatchStatus.QUEUED
    assert len(stub.requests) == 1
    request = stub.requests[0]
    assert request.url == f"{STUB_BASE}/emails"
    assert request.headers["idempotency-key"] == dispatch.mail_id
    assert request.body == {
        "from": SENDER,
        "to": ["user@example.com"],
        "subject": "Welcome",
        "text": "body",
        "html": "<p>body</p>",
    }
    captured = capsys.readouterr()
    everything = stderr.getvalue() + caplog.text + captured.out + captured.err
    assert "outcome=sent" in everything
    assert "127.0.0.1:18025" not in everything


async def test_without_an_override_mail_goes_to_the_production_address(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _mail(monkeypatch)
    monkeypatch.setenv("PUBLIC_BASE_URL", "http://localhost:5173")
    monkeypatch.setenv("CELERY_TASK_ALWAYS_EAGER", "true")
    monkeypatch.setenv("REDIS_URL", CLOSED_PORT_REDIS_URL)
    catch_all = FakeResend(intercept_all=True)
    catch_all.install(monkeypatch)

    dispatch = await create_app().state.mail_service.enqueue(sample_message())

    assert dispatch.status is DispatchStatus.QUEUED
    assert [request.url for request in catch_all.requests] == [RESEND_EMAILS_URL]
