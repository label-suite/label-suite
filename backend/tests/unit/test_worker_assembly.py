"""The worker's assembly point ``app.worker`` (design D1, D2).

Spec ``runtime-config`` "worker 只需要自己的設定" and "寄信服務只看有沒有設定" (the worker
half), and the worker halves of "信中連結的對外網址在啟動時驗證" and "寄信服務位址只在非正式層
可覆寫" (self-register task 2.2): importing ``app.worker`` reads ``WorkerSettings`` from
the environment, so it is run in a subprocess with a scrubbed environment instead of the
test process.

Spec ``daily-scheduler`` (task 1.5): "到了每日觸發時刻，已登記的每日工作被送進佇列並執行",
"排程表與登記清單一致" and "登記一列後就被排進每日觸發". The probe imports ``app.worker``,
switches the broker to ``memory://`` and rebuilds ``beat_schedule`` from ``DAILY_JOBS`` with
the fake clock (``tests.support.clock``), records publishes with ``PublishSpy`` and then
runs each recorded message in-process, as the worker would.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[2]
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
"""The heartbeat, the five account purges, avatar reclaim, the audit personal-data purge,
the clean-up of overdue IAA jobs, the waiting reviews, the rounds of the stand-in, the sweep of
unused dataset files, the deletion of unused search texts and that of what replaced dataset versions
held, and the clean-up of the exports."""
DAILY_TASKS = (
    "app.scheduler.tasks.daily_heartbeat",
    *(f"app.modules.account.tasks.{name}" for name in DAILY_NAMES[1:-8]),
    "app.scheduler.tasks.purge_audit_personal_data",
    "app.modules.task.tasks.fail_overdue_iaa_jobs",
    "app.modules.task.tasks.assign_all_waiting_reviews",
    "app.modules.task.tasks.requeue_stand_in_iaa_rounds",
    "app.modules.dataset.tasks.sweep_orphan_dataset_files",
    "app.modules.task.tasks.purge_unused_search_texts",
    "app.modules.task.tasks.remove_replaced_datasets",
    "app.modules.task.tasks.clean_up_task_exports",
)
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
_PROBE = """
from app import worker
from app.core.celery_app import settings_of
app = worker.celery_app
print(sorted(app.conf.include))
print(app.conf.broker_url)
print(settings_of(app) is not None)
modules_before_start = sorted(m for m in __import__("sys").modules if m.startswith("app.modules"))
app.loader.import_default_modules()  # what the worker does at start-up
print("app.mail.tasks.send_mail" in app.tasks)
print(modules_before_start)
"""


def _import_worker(tmp_path: Path, **env: str) -> subprocess.CompletedProcess[str]:
    base = {k: v for k, v in os.environ.items() if k not in _SCRUBBED}
    return subprocess.run(  # noqa: S603 - fixed argv, no shell
        [sys.executable, "-c", _PROBE],
        cwd=tmp_path,
        env={**base, "PYTHONPATH": str(BACKEND_DIR), **env},
        capture_output=True,
        text=True,
        check=False,
    )


@pytest.mark.parametrize("database_url", [None, "postgresql://user:pw@db/app"])
def test_the_worker_loads_without_api_only_settings(
    tmp_path: Path, database_url: str | None
) -> None:
    env = {"DATABASE_URL": database_url} if database_url else {}

    result = _import_worker(tmp_path, REDIS_URL="redis://redis:6379", **env)

    assert result.returncode == 0, result.stderr
    assert result.stdout.splitlines() == [
        "['app.mail.tasks', 'app.modules.account.tasks', 'app.modules.dataset.tasks', "
        "'app.modules.task.tasks', "
        "'app.scheduler.tasks']",
        "redis://redis:6379/0",
        "True",
        "True",
        "[]",
    ]


def test_the_worker_refuses_a_mail_key_without_a_sender(tmp_path: Path) -> None:
    result = _import_worker(tmp_path, RESEND_API_KEY="re_CANARY-key")

    assert result.returncode != 0
    assert "MAIL_FROM" in result.stderr
    assert "re_CANARY-key" not in result.stderr


def test_the_worker_refuses_a_bad_log_level_without_echoing_it(tmp_path: Path) -> None:
    result = _import_worker(tmp_path, LOG_LEVEL="CANARY-verbose")

    assert result.returncode != 0
    assert "LOG_LEVEL" in result.stderr
    assert "CANARY-verbose" not in result.stderr


def test_the_worker_needs_no_public_base_url(tmp_path: Path) -> None:
    result = _import_worker(tmp_path, RESEND_API_KEY="re_test", MAIL_FROM="noreply@example.test")

    assert result.returncode == 0, result.stderr


def test_the_worker_refuses_a_resend_api_base_url_on_the_production_tier(
    tmp_path: Path,
) -> None:
    result = _import_worker(
        tmp_path,
        DATABASE_URL="postgresql://user:CANARY-pw@db/app",
        RESEND_API_BASE_URL="http://mail-stub:8025",
    )

    assert result.returncode != 0
    assert "RESEND_API_BASE_URL" in result.stderr
    assert "CANARY-pw" not in result.stderr
    assert "mail-stub" not in result.stderr


_DAILY_PROBE = """
import json, sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
import pytest
from app import worker
from app.core.celery_app import settings_of
from app.core.log_config import configure_logging
from app.scheduler.beat import LabelSuiteScheduler
from app.scheduler.jobs import DailyJob, build_beat_schedule
from tests.support.clock import fake_utc_now, set_fake_now
from tests.support.mail import PublishSpy

app = worker.celery_app
app.conf.broker_url = "memory://"
extra = sys.argv[1] == "extra"
jobs = list(worker.DAILY_JOBS)
if extra:
    from tests.support.daily_jobs import PROBE_TASK_NAME
    app.conf.include = [*worker.TASK_MODULES, "tests.support.daily_jobs"]
    jobs.append(DailyJob(name="probe_job", task=PROBE_TASK_NAME))
trigger = settings_of(app).daily_jobs_utc_time
app.conf.beat_schedule = build_beat_schedule(jobs, trigger, fake_utc_now)
app.loader.import_default_modules()
configure_logging(settings_of(app))
monkeypatch = pytest.MonkeyPatch()
spy = PublishSpy().install(monkeypatch)
day = datetime(2026, 3, 10, tzinfo=UTC)
state = Path.cwd()
at_trigger = datetime.combine(day.date(), trigger, UTC)
set_fake_now(at_trigger - timedelta(minutes=1))
scheduler = LabelSuiteScheduler(
    app, lazy=True, schedule_filename=str(state / "s"), heartbeat_path=state / "alive"
)
scheduler.setup_schedule()
scheduler.tick()
before = len(spy.calls)
set_fake_now(at_trigger)
for _ in range(len(jobs) + 1):
    scheduler.tick()
scheduler.close()
published = []
for body, kwargs in spy.calls[before:]:
    args, task_kwargs, _ = body
    name = kwargs["headers"]["task"]
    queue = kwargs["routing_key"]
    published.append({"task": name, "queue": queue, "args": list(args), "kwargs": task_kwargs})
    # The purges and the IAA clean-up need a migrated database.
    if not name.startswith("app.modules.") and not name.endswith(".purge_audit_personal_data"):
        app.tasks[name].apply(args, task_kwargs)
monkeypatch.undo()
print(json.dumps({
    "before": before,
    "published": published,
    "schedule": list(app.conf.beat_schedule),
    "jobs": [job.name for job in worker.DAILY_JOBS],
    "registered": [job.task in app.tasks for job in worker.DAILY_JOBS],
    "ignore_result": [app.tasks[job.task].ignore_result for job in worker.DAILY_JOBS],
    "limits": [[job.soft_time_limit, job.time_limit] for job in worker.DAILY_JOBS],
    "scheduler": app.conf.beat_scheduler is LabelSuiteScheduler,
    "deadline": app.conf.beat_cron_starting_deadline,
}))
"""


def _daily_probe(tmp_path: Path, mode: str = "plain") -> subprocess.CompletedProcess[str]:
    base = {k: v for k, v in os.environ.items() if k not in _SCRUBBED}
    return subprocess.run(  # noqa: S603 - fixed argv, no shell
        [sys.executable, "-c", _DAILY_PROBE, mode],
        cwd=tmp_path,
        env={**base, "PYTHONPATH": str(BACKEND_DIR), "REDIS_URL": "redis://redis:6379"},
        capture_output=True,
        text=True,
        check=False,
    )


def test_at_the_trigger_time_each_daily_job_is_queued_and_run(tmp_path: Path) -> None:
    result = _daily_probe(tmp_path)

    assert result.returncode == 0, result.stderr
    report = json.loads(result.stdout)
    assert report["before"] == 0
    assert sorted(report["published"], key=lambda entry: entry["task"]) == [
        {"task": task, "queue": "default", "args": [], "kwargs": {}} for task in sorted(DAILY_TASKS)
    ]
    messages = [line.split("msg=", 1)[1] for line in result.stderr.splitlines() if "msg=" in line]
    daily = [m for m in messages if m.startswith("dailyJob=")]
    assert daily[:2] == [
        "dailyJob=daily_heartbeat outcome=started",
        "dailyJob=daily_heartbeat outcome=alive",
    ]
    assert daily[2].startswith("dailyJob=daily_heartbeat outcome=succeeded durationMs=")
    assert f"scheduler=enabled at=18:00Z jobs={','.join(DAILY_NAMES)}" in messages


def test_the_beat_schedule_matches_the_registered_daily_jobs(tmp_path: Path) -> None:
    result = _daily_probe(tmp_path)

    assert result.returncode == 0, result.stderr
    report = json.loads(result.stdout)
    assert report["jobs"] == list(DAILY_NAMES)
    assert report["schedule"] == report["jobs"]
    assert all(report["registered"])
    assert all(report["ignore_result"])
    assert report["limits"] == [[270, 300]] * len(DAILY_NAMES)
    assert report["scheduler"] is True
    assert report["deadline"] is None


def test_the_audit_personal_data_purge_is_a_registered_daily_job(tmp_path: Path) -> None:
    """Spec ``audit-log`` "清除登記為每日工作": the job list names the purge."""
    result = _daily_probe(tmp_path)

    assert result.returncode == 0, result.stderr
    report = json.loads(result.stdout)
    assert "purge_audit_personal_data" in report["jobs"]
    assert report["registered"][report["jobs"].index("purge_audit_personal_data")] is True


def test_one_added_registration_is_triggered_with_the_others(tmp_path: Path) -> None:
    result = _daily_probe(tmp_path, "extra")

    assert result.returncode == 0, result.stderr
    report = json.loads(result.stdout)
    assert sorted(entry["task"] for entry in report["published"]) == sorted(
        [*DAILY_TASKS, "tests.support.daily_jobs.probe_job"]
    )
    assert "probe_job ran" in result.stderr


def test_the_worker_module_wires_the_scheduler_without_the_api_settings(tmp_path: Path) -> None:
    probe = (
        "from app import worker\n"
        "from app.scheduler.beat import LabelSuiteScheduler\n"
        "conf = worker.celery_app.conf\n"
        "print(list(conf.beat_schedule), conf.beat_scheduler is LabelSuiteScheduler)\n"
    )
    base = {k: v for k, v in os.environ.items() if k not in _SCRUBBED}
    result = subprocess.run(  # noqa: S603 - fixed argv, no shell
        [sys.executable, "-c", probe],
        cwd=tmp_path,
        env={**base, "PYTHONPATH": str(BACKEND_DIR), "DAILY_JOBS_UTC_TIME": "03:30"},
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == f"{list(DAILY_NAMES)} True"


def test_the_worker_refuses_a_bad_daily_jobs_time_without_echoing_it(tmp_path: Path) -> None:
    result = _import_worker(tmp_path, DAILY_JOBS_UTC_TIME="CANARY-25:61")

    assert result.returncode != 0
    assert "DAILY_JOBS_UTC_TIME: must be HH:MM in UTC (00:00-23:59)" in result.stderr
    assert "CANARY-25:61" not in result.stderr


_DATABASE_PROBE = """
import sys
from app import worker
from app.core.celery_app import database_of
print(database_of(worker.celery_app).engine is None)
print("psycopg2" in sys.modules)
"""


@pytest.mark.parametrize("database_url", [None, "postgresql://user:pw@127.0.0.1:1/app"])
def test_importing_the_worker_opens_no_database(tmp_path: Path, database_url: str | None) -> None:
    """Spec ``worker-database`` "不帶資料庫設定的行程建立 Celery app 時不連資料庫", import half."""
    base = {k: v for k, v in os.environ.items() if k not in _SCRUBBED}
    env = {"DATABASE_URL": database_url} if database_url else {}
    sqlite_path = tmp_path / "missing" / "lite.db"

    result = subprocess.run(  # noqa: S603 - fixed argv, no shell
        [sys.executable, "-c", _DATABASE_PROBE],
        cwd=tmp_path,
        env={**base, "PYTHONPATH": str(BACKEND_DIR), "SQLITE_PATH": str(sqlite_path), **env},
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    assert result.stdout.splitlines() == ["True", "False"]
    assert not sqlite_path.parent.exists()


_REFERENCES_PROBE = """
import json, sys
from app import worker
from app.modules.account.service.session_references import load_session_references
before = sorted(m for m in sys.modules if m.startswith("app.modules.task"))
loaded = load_session_references(worker.celery_app)
print(json.dumps({
    "registered": list(worker.SESSION_REFERENCE_SOURCES),
    "before": before,
    "loaded": [type(source).__name__ for source in loaded.sources],
}))
"""


def test_the_worker_registers_the_annotation_history_as_a_source_of_references(
    tmp_path: Path,
) -> None:
    """Spec ``account-retention`` "實際執行的每日工作有登記標記歷程": every name can be loaded."""
    base = {k: v for k, v in os.environ.items() if k not in _SCRUBBED}
    result = subprocess.run(  # noqa: S603 - fixed argv, no shell
        [sys.executable, "-c", _REFERENCES_PROBE],
        cwd=tmp_path,
        env={**base, "PYTHONPATH": str(BACKEND_DIR)},
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    report = json.loads(result.stdout)
    assert report["registered"] == [
        "app.modules.task.service.history_session_references:HistorySessionReferences"
    ]
    assert report["before"] == []
    assert report["loaded"] == ["HistorySessionReferences"]
