"""``DATASET_DIGEST_KEY`` in the settings and at its source (spec runtime-config, dataset-import).

The rules of a stored secret are tested in ``test_stored_secret.py``; here is what this one
adds: its name, its file, and that it never stands in for ``AUTH_SECRET`` or the reverse.
"""

import logging
import secrets
import stat
from pathlib import Path

import pytest
from pydantic import SecretStr

from app.core.auth_secret import resolve_auth_secret
from app.core.config import ConfigError, Settings, load_settings
from app.core.dataset_digest_key import KEY_FILE_NAME, resolve_dataset_digest_key

POSTGRES_URL = "postgresql+asyncpg://user:placeholder@127.0.0.1:5432/app"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    for name in ("DATABASE_URL", "AUTH_SECRET", "DATASET_DIGEST_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", "http://localhost:5173")
    monkeypatch.setenv("SQLITE_PATH", str(tmp_path / "data" / "a.db"))


def test_a_set_key_is_used_and_stays_out_of_the_repr(monkeypatch: pytest.MonkeyPatch) -> None:
    value = "CANARY-" + secrets.token_urlsafe(32)
    monkeypatch.setenv("DATASET_DIGEST_KEY", value)

    settings = load_settings(Settings)

    assert resolve_dataset_digest_key(settings).get_secret_value() == value
    assert "CANARY" not in repr(settings)


def test_a_key_that_is_too_short_is_refused_without_echoing_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DATASET_DIGEST_KEY", "CANARY-short")

    with pytest.raises(ConfigError) as caught:
        load_settings(Settings)

    assert str(caught.value).startswith("DATASET_DIGEST_KEY: ")
    assert "CANARY-short" not in str(caught.value)


@pytest.mark.parametrize("value", [None, ""])
def test_the_production_tier_needs_it_whatever_auth_secret_is(
    monkeypatch: pytest.MonkeyPatch, value: str | None
) -> None:
    monkeypatch.setenv("DATABASE_URL", POSTGRES_URL)
    monkeypatch.setenv("AUTH_SECRET", secrets.token_urlsafe(48))
    if value is not None:
        monkeypatch.setenv("DATASET_DIGEST_KEY", value)

    with pytest.raises(ConfigError, match="^DATASET_DIGEST_KEY: "):
        resolve_dataset_digest_key(load_settings(Settings))


def test_the_lite_tier_keeps_its_own_file_next_to_the_auth_secret(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    settings = load_settings(Settings)

    key = resolve_dataset_digest_key(settings).get_secret_value()
    auth = resolve_auth_secret(settings).get_secret_value()

    path = (tmp_path / "data").resolve() / KEY_FILE_NAME
    assert KEY_FILE_NAME == "dataset_digest_key"
    assert path.read_text(encoding="utf-8") == key
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert key != auth
    assert resolve_dataset_digest_key(settings) == SecretStr(key)
    assert key not in caplog.text
