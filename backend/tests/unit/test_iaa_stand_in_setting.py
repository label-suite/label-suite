"""The ``IAA_STAND_IN_ENABLED`` setting (iaa-calculation-interface design D3, clarification Q1).

Spec ``runtime-config`` "IAA 替身只在非正式層可開啟", one group per scenario. The setting
sits in ``WorkerSettings``, so one check stops all four entries: the API, the worker, the
scheduler and the ``run_daily_jobs`` command. The refusals run each entry in a subprocess
with a scrubbed environment, because the last three read the environment at import. The
worker and the scheduler are both ``celery -A app.worker``, so importing that module is
the start of either.
"""

import json
import os
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

import pytest

from app.core.config import ConfigError, Settings, WorkerSettings, load_settings
from tests.unit.test_config import ENV_VARS, VALID_ORIGIN
from tests.unit.test_run_daily_jobs import run as run_daily_jobs

BACKEND_DIR = Path(__file__).resolve().parents[2]
NAME = "IAA_STAND_IN_ENABLED"
PRODUCTION_URL = "postgresql://user:CANARY-pw@db/app"
API_ONLY = {"CORS_ALLOWED_ORIGINS": VALID_ORIGIN, "AUTH_SECRET": "x" * 32}

both_layers = pytest.mark.parametrize("cls", [Settings, WorkerSettings])


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Start every test from an environment that only satisfies the API's own settings."""
    for name in ENV_VARS:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", VALID_ORIGIN)
    monkeypatch.chdir(tmp_path)


def _start(code: str, tmp_path: Path, env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    base = {k: v for k, v in os.environ.items() if k not in (*ENV_VARS, "TEST_DATABASE_URL")}
    return subprocess.run(  # noqa: S603 - fixed argv, no shell
        [sys.executable, "-c", code],
        cwd=tmp_path,
        env={**base, "PYTHONPATH": str(BACKEND_DIR), **env},
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )


def _api(tmp_path: Path, env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return _start("from app.main import create_app; create_app()", tmp_path, {**API_ONLY, **env})


def _worker_or_scheduler(tmp_path: Path, env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return _start("import app.worker", tmp_path, env)


def _daily_jobs_command(tmp_path: Path, env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return run_daily_jobs(tmp_path, mode="spy", **env)


Entry = Callable[[Path, dict[str, str]], subprocess.CompletedProcess[str]]
every_entry = pytest.mark.parametrize(
    "entry",
    [
        pytest.param(_api, id="api"),
        pytest.param(_worker_or_scheduler, id="worker-and-scheduler"),
        pytest.param(_daily_jobs_command, id="run_daily_jobs"),
    ],
)


# --- 正式層打開 IAA 替身時拒絕啟動 ------------------------------------------------------


@every_entry
def test_the_production_tier_refuses_to_start_with_the_stand_in_on(
    entry: Entry, tmp_path: Path
) -> None:
    result = entry(tmp_path, {"DATABASE_URL": PRODUCTION_URL, NAME: "true"})

    assert result.returncode != 0
    assert f"{NAME}: must not be true when DATABASE_URL is set" in result.stderr
    assert "CANARY-pw" not in result.stdout + result.stderr


def test_the_refused_command_queues_and_runs_no_daily_job(tmp_path: Path) -> None:
    result = _daily_jobs_command(tmp_path, {"DATABASE_URL": PRODUCTION_URL, NAME: "true"})

    assert result.returncode == 2
    assert json.loads(result.stdout) == []
    assert "dailyJob" not in result.stderr


# --- 正式層沒有打開替身時正常載入 -------------------------------------------------------


@both_layers
@pytest.mark.parametrize("raw", [None, "false"])
def test_the_production_tier_loads_with_the_stand_in_off(
    monkeypatch: pytest.MonkeyPatch, cls: type[WorkerSettings], raw: str | None
) -> None:
    monkeypatch.setenv("DATABASE_URL", PRODUCTION_URL)
    if raw is not None:
        monkeypatch.setenv(NAME, raw)

    assert load_settings(cls).iaa_stand_in_enabled is False


# --- Lite 層可以打開替身，預設是關的 ----------------------------------------------------


@both_layers
@pytest.mark.parametrize(("raw", "expected"), [(None, False), ("true", True)])
def test_the_lite_tier_may_turn_the_stand_in_on_and_defaults_to_off(
    monkeypatch: pytest.MonkeyPatch, cls: type[WorkerSettings], raw: str | None, expected: bool
) -> None:
    if raw is not None:
        monkeypatch.setenv(NAME, raw)

    assert load_settings(cls).iaa_stand_in_enabled is expected


# --- IAA_STAND_IN_ENABLED 不是布林值時拒絕啟動 ------------------------------------------


@both_layers
def test_a_value_that_is_not_a_boolean_is_refused_without_echoing_it(
    monkeypatch: pytest.MonkeyPatch, cls: type[WorkerSettings]
) -> None:
    monkeypatch.setenv(NAME, "CANARY-maybe")

    with pytest.raises(ConfigError) as excinfo:
        load_settings(cls)

    assert str(excinfo.value).startswith(f"{NAME}: ")
    assert "CANARY-maybe" not in str(excinfo.value)


@every_entry
def test_no_entry_starts_with_a_value_that_is_not_a_boolean(entry: Entry, tmp_path: Path) -> None:
    result = entry(tmp_path, {NAME: "CANARY-maybe"})

    assert result.returncode != 0
    assert NAME in result.stderr
    assert "CANARY-maybe" not in result.stdout + result.stderr
