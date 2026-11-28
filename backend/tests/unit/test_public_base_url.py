"""Unit tests for ``PUBLIC_BASE_URL`` (self-register task 2.2, design D6).

Spec ``runtime-config`` "信中連結的對外網址在啟動時驗證": the settings-level half (the
start-up half through ``create_app`` and uvicorn is in
``tests/integration/test_mail_settings_startup.py``). The value is checked whenever it
is set, required once a mail service is configured, stored without its trailing ``/``,
and never echoed in an error. Only the API layer (``Settings``) has it.
"""

from pathlib import Path

import pytest

from app.core.config import ConfigError, DatabaseSettings, Settings, WorkerSettings, load_settings
from tests.unit.test_config import ENV_VARS, VALID_MAIL_FROM, VALID_ORIGIN


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Start every test from an empty settings environment inside ``tmp_path``."""
    for name in ENV_VARS:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.chdir(tmp_path)


def _load_error(cls: type[DatabaseSettings] = Settings) -> ConfigError:
    with pytest.raises(ConfigError) as excinfo:
        load_settings(cls)
    return excinfo.value


def _mail_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", VALID_ORIGIN)
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("MAIL_FROM", VALID_MAIL_FROM)


@pytest.mark.parametrize("value", [None, ""])
def test_mail_without_a_public_base_url_fails_naming_it(
    monkeypatch: pytest.MonkeyPatch, value: str | None
) -> None:
    _mail_configured(monkeypatch)
    if value is not None:
        monkeypatch.setenv("PUBLIC_BASE_URL", value)

    error = _load_error()

    lines = str(error).splitlines()
    assert len(lines) == 1
    assert lines[0].startswith("PUBLIC_BASE_URL: ")
    assert "re_test" not in str(error)


@pytest.mark.parametrize("value", [None, ""])
def test_no_mail_needs_no_public_base_url(
    monkeypatch: pytest.MonkeyPatch, value: str | None
) -> None:
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", VALID_ORIGIN)
    if value is not None:
        monkeypatch.setenv("PUBLIC_BASE_URL", value)

    settings = load_settings(Settings)

    assert settings.public_base_url is None
    assert settings.mail_configured() is False


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("https://labels.example.test", "https://labels.example.test"),
        ("https://labels.example.test/", "https://labels.example.test"),
        ("https://labels.example.test/suite/", "https://labels.example.test/suite"),
        ("http://localhost:8080", "http://localhost:8080"),
        ("http://127.0.0.1:5173/app", "http://127.0.0.1:5173/app"),
    ],
)
def test_public_base_url_is_accepted_without_its_trailing_slash(
    monkeypatch: pytest.MonkeyPatch, value: str, expected: str
) -> None:
    _mail_configured(monkeypatch)
    monkeypatch.setenv("PUBLIC_BASE_URL", value)

    assert load_settings(Settings).public_base_url == expected


@pytest.mark.parametrize(
    "value",
    [
        "ftp://CANARY-host.example",
        "https://CANARY-host.example/?a=1",
        "https://CANARY-host.example/?",
        "https://CANARY-host.example/#x",
        "https://CANARY-host.example#",
        "https://user:pw@CANARY-host.example",
        "https://user@CANARY-host.example",
        "https://CANARY-host.example/a\rb",
        "https://CANARY-host.example/a\nb",
        "CANARY-host.example",
        "https://",
        "https://CANARY-host.example:notaport",
    ],
)
@pytest.mark.parametrize("mail", [True, False])
def test_bad_public_base_url_fails_without_echoing_it(
    monkeypatch: pytest.MonkeyPatch, value: str, mail: bool
) -> None:
    if mail:
        _mail_configured(monkeypatch)
    else:
        monkeypatch.setenv("CORS_ALLOWED_ORIGINS", VALID_ORIGIN)
    monkeypatch.setenv("PUBLIC_BASE_URL", value)

    error = _load_error()

    assert str(error).startswith("PUBLIC_BASE_URL: ")
    assert "CANARY-host" not in str(error)


def test_the_worker_layer_has_no_public_base_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("MAIL_FROM", VALID_MAIL_FROM)

    settings = load_settings(WorkerSettings)

    assert settings.mail_configured() is True
    assert "public_base_url" not in WorkerSettings.model_fields
    assert "public_base_url" in Settings.model_fields
