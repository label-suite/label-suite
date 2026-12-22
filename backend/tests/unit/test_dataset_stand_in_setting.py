"""The ``DATASET_SOURCE_STAND_IN_ENABLED`` setting (trial-rounds system-design §資料集項目來源).

Spec ``runtime-config`` "資料集替身只在非正式層可開啟", one group per scenario. The setting sits
in ``Settings``: only the API publishes, so the worker, the scheduler and the
``run_daily_jobs`` command never read it, not even to refuse a value. The API's refusal runs
in a subprocess with a scrubbed environment, the way ``uvicorn`` starts it.
"""

import os
import subprocess
import sys
from pathlib import Path

import pytest

from app.core.config import ConfigError, Settings, WorkerSettings, load_settings
from tests.unit.test_config import ENV_VARS, VALID_ORIGIN
from tests.unit.test_run_daily_jobs import run as run_daily_jobs

BACKEND_DIR = Path(__file__).resolve().parents[2]
NAME = "DATASET_SOURCE_STAND_IN_ENABLED"
PRODUCTION_URL = "postgresql://user:CANARY-pw@db/app"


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


# --- 正式層打開資料集替身時拒絕啟動 -----------------------------------------------------


def test_the_api_refuses_to_start_on_the_production_tier_with_the_stand_in_on(
    tmp_path: Path,
) -> None:
    result = _start(
        "from app.main import create_app; create_app()",
        tmp_path,
        {
            "CORS_ALLOWED_ORIGINS": VALID_ORIGIN,
            "AUTH_SECRET": "x" * 32,
            "DATABASE_URL": PRODUCTION_URL,
            NAME: "true",
        },
    )

    assert result.returncode != 0
    assert f"{NAME}: must not be true when DATABASE_URL is set" in result.stderr
    assert "CANARY-pw" not in result.stdout + result.stderr


# --- 資料集替身預設是關的 ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("database_url", "raw", "expected"),
    [
        (None, None, False),
        (None, "false", False),
        (None, "true", True),
        (PRODUCTION_URL, None, False),
        (PRODUCTION_URL, "false", False),
    ],
)
def test_the_stand_in_is_off_unless_the_lite_tier_turns_it_on(
    monkeypatch: pytest.MonkeyPatch, database_url: str | None, raw: str | None, expected: bool
) -> None:
    if database_url is not None:
        monkeypatch.setenv("DATABASE_URL", database_url)
    if raw is not None:
        monkeypatch.setenv(NAME, raw)

    assert load_settings(Settings).dataset_source_stand_in_enabled is expected


# --- 資料集替身的值不是布林時拒絕啟動 ---------------------------------------------------


def test_a_value_that_is_not_a_boolean_is_refused_without_echoing_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(NAME, "CANARY-maybe")

    with pytest.raises(ConfigError) as excinfo:
        load_settings(Settings)

    assert str(excinfo.value).startswith(f"{NAME}: ")
    assert "CANARY-maybe" not in str(excinfo.value)


# --- worker、scheduler 與每日工作的觸發指令不讀它 ---------------------------------------


@pytest.mark.parametrize("raw", ["true", "CANARY-maybe"])
def test_the_background_entries_never_read_it(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, raw: str
) -> None:
    monkeypatch.setenv("DATABASE_URL", PRODUCTION_URL)
    monkeypatch.setenv(NAME, raw)

    assert not hasattr(load_settings(WorkerSettings), "dataset_source_stand_in_enabled")
    assert _start("import app.worker", tmp_path, {NAME: raw}).returncode == 0
    assert run_daily_jobs(tmp_path, mode="spy", **{NAME: raw}).returncode == 0
