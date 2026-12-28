"""The ``run_daily_jobs`` command (daily-scheduler design D9; api-contract §命令列).

Spec ``daily-scheduler``: "以指令立即觸發每日工作" › "行程內執行時指令自己跑完每日工作" and
"指令送出的工作帶時間上限", and the six scenarios of "觸發指令的錯誤結束碼". The command
imports ``app.worker``, which reads the environment at import, so every case runs in a
subprocess with a scrubbed environment. ``PublishSpy`` stands in for Redis where a publish
must be seen; the unreachable-queue case really tries an unresolvable host.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]
_SCRUBBED = (
    "CORS_ALLOWED_ORIGINS",
    "AUTH_SECRET",
    "DATASET_DIGEST_KEY",
    "DATABASE_URL",
    "SQLITE_PATH",
    "LOG_LEVEL",
    "REDIS_URL",
    "RESEND_API_KEY",
    "MAIL_FROM",
    "CELERY_TASK_ALWAYS_EAGER",
    "TEST_DATABASE_URL",
    "PUBLIC_BASE_URL",
    "RESEND_API_BASE_URL",
    "DAILY_JOBS_UTC_TIME",
    "IAA_STAND_IN_ENABLED",
)
_RUN = """
import json, sys
import pytest
from tests.support.mail import PublishSpy

mode, argv = sys.argv[1], sys.argv[2:]
spy = PublishSpy().install(pytest.MonkeyPatch()) if mode == "spy" else None
if mode == "failing":
    from app import worker
    from app.scheduler.jobs import DailyJob
    from tests.support.daily_jobs import FAILING_TASK_NAME
    worker.celery_app.conf.include = [*worker.TASK_MODULES, "tests.support.daily_jobs"]
    worker.DAILY_JOBS = (*worker.DAILY_JOBS, DailyJob(name="failing_job", task=FAILING_TASK_NAME))
    from app.scheduler.observability import install_daily_job_log
    install_daily_job_log(worker.DAILY_JOBS)
from app.scripts.run_daily_jobs import main
code = main(argv)
if spy is not None:
    print(json.dumps([
        {
            "task": kwargs["headers"]["task"],
            "queue": kwargs["routing_key"],
            "timelimit": list(kwargs["headers"]["timelimit"]),
            "expires": kwargs["headers"]["expires"],
            "args": list(body[0]),
        }
        for body, kwargs in spy.calls
    ]))
sys.exit(code)
"""


def run(
    tmp_path: Path, *argv: str, mode: str = "plain", **env: str
) -> subprocess.CompletedProcess[str]:
    base = {k: v for k, v in os.environ.items() if k not in _SCRUBBED}
    return subprocess.run(  # noqa: S603 - fixed argv, no shell
        [sys.executable, "-c", _RUN, mode, *argv],
        cwd=tmp_path,
        env={**base, "PYTHONPATH": str(BACKEND_DIR), **env},
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )


def migrated_lite(tmp_path: Path) -> dict[str, str]:
    """Migrate a Lite SQLite file in ``tmp_path``; return the env that points the command at it.

    The account purges among the daily jobs read and write the database, as they do on a
    real Lite deployment, which is always migrated before the command is run.
    """
    sqlite_path = str(tmp_path / "lite.db")
    base = {k: v for k, v in os.environ.items() if k not in _SCRUBBED}
    done = subprocess.run(  # noqa: S603 - fixed argv, no shell
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND_DIR,
        env={**base, "SQLITE_PATH": sqlite_path},
        capture_output=True,
        text=True,
        check=False,
        timeout=120,
    )
    assert done.returncode == 0, done.stderr
    return {"SQLITE_PATH": sqlite_path}


DAILY_NAMES = (
    "daily_heartbeat",
    "purge_login_sessions",
    "purge_refresh_tokens",
    "purge_registration_requests",
    "purge_password_reset_requests",
    "purge_email_change_requests",
    "reclaim_avatar_files",
    "purge_audit_personal_data",
    "fail_overdue_iaa_jobs",
    "assign_all_waiting_reviews",
    "requeue_stand_in_iaa_rounds",
    "sweep_orphan_dataset_files",
    "purge_unused_search_texts",
    "remove_replaced_datasets",
    "clean_up_task_exports",
)


def messages(result: subprocess.CompletedProcess[str]) -> list[str]:
    return [line.split("msg=", 1)[1] for line in result.stderr.splitlines() if "msg=" in line]


# --- 以指令立即觸發每日工作 -------------------------------------------------------------


def test_in_process_the_command_runs_every_daily_job_itself(tmp_path: Path) -> None:
    result = run(tmp_path, CELERY_TASK_ALWAYS_EAGER="true", **migrated_lite(tmp_path))

    assert result.returncode == 0, result.stderr
    assert result.stdout == ""
    assert "dailyJob=daily_heartbeat outcome=alive" in messages(result)
    for name in DAILY_NAMES:
        assert any(m.startswith(f"dailyJob={name} outcome=succeeded") for m in messages(result))
    assert "datasetFileSweep seen=0 deleted=0 failed=0 complete=true" in messages(result)
    assert (
        "accountRetention=login_sessions removed=0 scrubbed=0 batches=0 complete=true"
        in messages(result)
    )
    assert messages(result)[-1] == f"dailyJobsTriggered={','.join(DAILY_NAMES)} mode=in_process"


def test_queued_the_command_publishes_with_the_time_limits(tmp_path: Path) -> None:
    result = run(tmp_path, "--job", "daily_heartbeat", mode="spy", REDIS_URL="redis://redis:6379")

    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == [
        {
            "task": "app.scheduler.tasks.daily_heartbeat",
            "queue": "default",
            "timelimit": [300, 270],
            "expires": None,
            "args": [],
        }
    ]
    assert messages(result)[-1] == "dailyJobsTriggered=daily_heartbeat mode=queued"
    assert "dailyJob=" not in result.stderr


def test_the_overdue_iaa_clean_up_can_be_triggered_alone(tmp_path: Path) -> None:
    """Spec ``iaa-calculation`` "收尾登記為每日工作": the command triggers it at once."""
    result = run(
        tmp_path,
        "--job",
        "fail_overdue_iaa_jobs",
        CELERY_TASK_ALWAYS_EAGER="true",
        **migrated_lite(tmp_path),
    )

    assert result.returncode == 0, result.stderr
    assert "iaaOverdue failed=0 complete=true" in messages(result)
    assert messages(result)[-1] == "dailyJobsTriggered=fail_overdue_iaa_jobs mode=in_process"


def test_the_rounds_of_the_stand_in_can_be_requeued_alone(tmp_path: Path) -> None:
    """Spec ``iaa-calculation`` "重新排入登記為每日工作": the command triggers it at once."""
    result = run(
        tmp_path,
        "--job",
        "requeue_stand_in_iaa_rounds",
        CELERY_TASK_ALWAYS_EAGER="true",
        **migrated_lite(tmp_path),
    )

    assert result.returncode == 0, result.stderr
    assert "iaaRecompute queued=0 complete=true" in messages(result)
    assert messages(result)[-1] == "dailyJobsTriggered=requeue_stand_in_iaa_rounds mode=in_process"


# --- 觸發指令的錯誤結束碼 ---------------------------------------------------------------


def test_an_unregistered_job_name_lists_the_registered_ones(tmp_path: Path) -> None:
    result = run(tmp_path, "--job", "no_such_job", mode="spy")

    assert result.returncode == 2
    assert "daily_heartbeat" in result.stderr
    assert "no_such_job" not in result.stderr
    assert json.loads(result.stdout) == []


def test_a_badly_shaped_job_name_lists_the_registered_ones(tmp_path: Path) -> None:
    result = run(tmp_path, "--job", "Bad-Name", mode="spy")

    assert result.returncode == 2
    assert "daily_heartbeat" in result.stderr
    assert "Bad-Name" not in result.stderr
    assert json.loads(result.stdout) == []


def test_a_bad_setting_stops_the_command_naming_only_the_variable(tmp_path: Path) -> None:
    result = run(tmp_path, mode="spy", DAILY_JOBS_UTC_TIME="CANARY-25:61")

    assert result.returncode == 2
    assert "DAILY_JOBS_UTC_TIME" in result.stderr
    assert "CANARY-25:61" not in result.stderr
    assert "Traceback" not in result.stderr
    assert json.loads(result.stdout) == []


def test_an_unknown_argument_is_refused_without_echoing_it(tmp_path: Path) -> None:
    result = run(tmp_path, "--force=CANARY-arg", mode="spy")

    assert result.returncode == 2
    assert "CANARY-arg" not in result.stderr
    assert json.loads(result.stdout) == []


def test_a_positional_argument_and_a_repeated_job_are_refused(tmp_path: Path) -> None:
    positional = run(tmp_path, "CANARY-positional", mode="spy")
    repeated = run(tmp_path, "--job", "daily_heartbeat", "--job", "daily_heartbeat", mode="spy")

    assert positional.returncode == 2
    assert "CANARY-positional" not in positional.stderr
    assert repeated.returncode == 2
    assert json.loads(repeated.stdout) == []


def test_an_unreachable_queue_ends_with_1_without_the_address(tmp_path: Path) -> None:
    result = run(tmp_path, REDIS_URL="redis://canary-host-unreachable:6390")

    assert result.returncode == 1
    errors = [line for line in result.stderr.splitlines() if "level=ERROR" in line]
    assert len(errors) == 1
    assert "reason=queue_unavailable" in errors[0]
    assert "daily_heartbeat" in errors[0]
    assert "canary-host-unreachable" not in result.stderr
    assert "Traceback" not in result.stderr


def test_in_process_a_failing_job_ends_with_1_naming_it(tmp_path: Path) -> None:
    result = run(
        tmp_path, mode="failing", CELERY_TASK_ALWAYS_EAGER="true", **migrated_lite(tmp_path)
    )

    assert result.returncode == 1
    errors = [m for m in messages(result) if "reason=job_failed" in m]
    assert errors == ["dailyJobsFailed=failing_job reason=job_failed"]
    assert "CANARY-failing" not in result.stderr
    assert "Traceback" not in result.stderr
    assert "dailyJob=daily_heartbeat outcome=alive" in messages(result)
    assert any(m.startswith("dailyJob=failing_job outcome=failed") for m in messages(result))
