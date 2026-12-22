"""Starting the API with and without ``DATASET_DIGEST_KEY`` (spec runtime-config).

The two scenarios that send a creation again after a restart are in
``tests/integration/task/test_task_create_dataset_replay.py``.
"""

import io
import secrets
import stat
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI

from app.core.config import ConfigError
from app.main import create_app
from tests.conftest import ALLOWED_ORIGIN
from tests.integration.uvicorn_process import SCRUBBED_ENVIRONMENT

pytestmark = pytest.mark.integration

POSTGRES_URL = "postgresql://user:placeholder@127.0.0.1:5432/app"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    for name in SCRUBBED_ENVIRONMENT:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", ALLOWED_ORIGIN)
    monkeypatch.setenv("SQLITE_PATH", str(tmp_path / "a.db"))


def _start(monkeypatch: pytest.MonkeyPatch) -> tuple[FastAPI, io.StringIO]:
    stderr = io.StringIO()
    monkeypatch.setattr(sys, "stderr", stderr)
    return create_app(), stderr


@pytest.mark.parametrize("value", [None, ""], ids=["unset", "empty"])
def test_the_production_tier_does_not_start_without_it(
    monkeypatch: pytest.MonkeyPatch, value: str | None
) -> None:
    """Scenario: 正式層沒設摘要密鑰時拒絕啟動."""
    monkeypatch.setenv("DATABASE_URL", POSTGRES_URL)
    monkeypatch.setenv("AUTH_SECRET", secrets.token_urlsafe(48))
    if value is not None:
        monkeypatch.setenv("DATASET_DIGEST_KEY", value)

    with pytest.raises(ConfigError, match="DATASET_DIGEST_KEY"):
        _start(monkeypatch)


def test_a_key_that_is_too_short_stops_the_start(monkeypatch: pytest.MonkeyPatch) -> None:
    """Scenario: 摘要密鑰太短時拒絕啟動."""
    monkeypatch.setenv("DATASET_DIGEST_KEY", "CANARY-short")

    with pytest.raises(ConfigError) as caught:
        _start(monkeypatch)

    assert "DATASET_DIGEST_KEY" in str(caught.value)
    assert "CANARY-short" not in str(caught.value)


def test_the_lite_tier_generates_it_once(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Scenario: Lite 層自動產生並重用 (the key file)."""
    first, first_log = _start(monkeypatch)
    path = tmp_path.resolve() / "dataset_digest_key"
    stored = path.read_text(encoding="utf-8")
    second, second_log = _start(monkeypatch)

    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    for app in (first, second):
        key = app.state.settings.dataset_digest_key
        assert key is not None and key.get_secret_value() == stored
        assert app.state.settings.auth_secret != key
    for log in (first_log, second_log):
        assert stored not in log.getvalue()
        assert "DATASET_DIGEST_KEY" in log.getvalue()
