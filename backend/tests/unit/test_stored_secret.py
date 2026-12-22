"""Unit tests for ``resolve_stored_secret``, the shared source of every deployment secret.

Spec ``runtime-config`` (dataset-import): a configured value is used on both tiers, the
production tier refuses to start without one, and the Lite tier generates one file next to
the SQLite file with mode ``0600`` and keeps it. ``test_auth_secret.py`` runs the same rules
through ``AUTH_SECRET``; here a made-up second secret shows that nothing rests on that name.
"""

import logging
import secrets
import stat
import subprocess
import sys
from pathlib import Path

import pytest
from pydantic import SecretStr

from app.core.config import ConfigError, Settings
from app.core.stored_secret import StoredSecretSpec, resolve_stored_secret

POSTGRES_URL = "postgresql+asyncpg://user:placeholder@127.0.0.1:5432/app"
LOGGER = logging.getLogger("tests.stored_secret")


def _settings(tmp_path: Path, database_url: str | None = None) -> Settings:
    return Settings(
        cors_allowed_origins=["http://localhost:5173"],
        database_url=database_url,
        sqlite_path=tmp_path / "data" / "a.db",
    )


def _spec(configured: str | None = None) -> StoredSecretSpec:
    return StoredSecretSpec(
        variable="PROBE_KEY",
        file_name="probe_key",
        min_length=32,
        configured=None if configured is None else SecretStr(configured),
        logger=LOGGER,
    )


def _file(tmp_path: Path) -> Path:
    return (tmp_path / "data").resolve() / "probe_key"


@pytest.mark.parametrize("database_url", [None, POSTGRES_URL])
def test_a_configured_value_is_used_and_no_file_is_written(
    tmp_path: Path, database_url: str | None
) -> None:
    value = secrets.token_urlsafe(48)

    resolved = resolve_stored_secret(_settings(tmp_path, database_url), _spec(value))

    assert resolved.get_secret_value() == value
    assert not _file(tmp_path).exists()


def test_a_configured_value_that_is_too_short_is_refused_without_echoing_it(
    tmp_path: Path,
) -> None:
    with pytest.raises(ConfigError) as caught:
        resolve_stored_secret(_settings(tmp_path), _spec("CANARY-short"))

    assert str(caught.value) == "PROBE_KEY: must be at least 32 characters"
    assert not _file(tmp_path).exists()


def test_the_production_tier_needs_the_variable(tmp_path: Path) -> None:
    with pytest.raises(ConfigError) as caught:
        resolve_stored_secret(_settings(tmp_path, POSTGRES_URL), _spec())

    assert str(caught.value) == "PROBE_KEY: required when DATABASE_URL is set"
    assert not _file(tmp_path).exists()


def test_the_lite_tier_generates_the_file_once_and_reuses_it(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG, logger=LOGGER.name)
    path = _file(tmp_path)

    first = resolve_stored_secret(_settings(tmp_path), _spec()).get_secret_value()
    second = resolve_stored_secret(_settings(tmp_path), _spec()).get_secret_value()

    assert first == second == path.read_text(encoding="utf-8")
    assert len(first) >= 32
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert [record.getMessage() for record in caplog.records] == [
        f"PROBE_KEY not set; generated a new secret at {path}",
        f"PROBE_KEY not set; using the secret stored at {path}",
    ]
    assert first not in caplog.text


def test_a_stored_value_that_is_too_short_is_refused_without_echoing_it(tmp_path: Path) -> None:
    path = _file(tmp_path)
    path.parent.mkdir(parents=True)
    path.write_text("CANARY-short", encoding="utf-8")
    path.chmod(0o600)

    with pytest.raises(ConfigError) as caught:
        resolve_stored_secret(_settings(tmp_path), _spec())

    assert str(caught.value).startswith("PROBE_KEY: ")
    assert "CANARY" not in str(caught.value)


def test_a_configured_value_stays_out_of_the_repr() -> None:
    assert "CANARY" not in repr(_spec("CANARY-" + "x" * 40))


_CHILD = """
import logging, sys
from pathlib import Path
from app.core.config import Settings
from app.core.stored_secret import StoredSecretSpec, resolve_stored_secret

settings = Settings(cors_allowed_origins=["http://localhost:5173"], sqlite_path=Path(sys.argv[1]))
spec = StoredSecretSpec("PROBE_KEY", "probe_key", 32, None, logging.getLogger("child"))
print("ready", flush=True)
sys.stdin.readline()
print(resolve_stored_secret(settings, spec).get_secret_value(), flush=True)
"""


def test_two_processes_starting_together_end_up_with_one_secret(tmp_path: Path) -> None:
    command = [sys.executable, "-c", _CHILD, str(tmp_path / "data" / "a.db")]
    children = [
        subprocess.Popen(  # noqa: S603 - our own interpreter and a constant script
            command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
        )
        for _ in range(2)
    ]
    for child in children:
        assert child.stdout is not None
        assert child.stdout.readline() == "ready\n"
    for child in children:
        assert child.stdin is not None
        child.stdin.write("go\n")
        child.stdin.flush()
    values = [child.communicate(timeout=30)[0].strip() for child in children]

    assert values[0] == values[1] == _file(tmp_path).read_text(encoding="utf-8")
    assert [p.name for p in _file(tmp_path).parent.iterdir()] == ["probe_key"]
