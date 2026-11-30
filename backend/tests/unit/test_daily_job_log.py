"""Fixed-field log lines for daily jobs and the Celery log filter (daily-scheduler design D8).

Spec ``daily-scheduler``: the three scenarios of "每日工作的執行結果寫成固定欄位的 log", the
two of "背景工作框架對每日工作的紀錄不含例外內容", "一支每日工作失敗不影響其他每日工作",
"示範用每日工作每天留下一行存活紀錄" and "每日工作的執行界線" › "超過時間上限的每日工作記為
失敗". Tasks run in-process through ``Task.apply`` (which still sends the task signals and
writes Celery's own trace records); the failing, retrying and timing-out tasks exist only
here. A hard time limit is simulated by raising ``TimeLimitExceeded`` inside the task. The
whole formatted output is read back through ``configure_logging(stream=...)``.
"""

import io
import logging
import re
import sqlite3
from collections.abc import Iterator
from datetime import UTC, datetime, time
from pathlib import Path
from typing import Any

import pytest
import sqlalchemy
import sqlalchemy.ext.asyncio
from celery import Task
from celery.exceptions import TimeLimitExceeded

from app.core.celery_app import LabelSuiteCelery, create_celery_app
from app.core.config import WorkerSettings
from app.core.log_config import configure_logging
from app.mail import tasks as mail_tasks
from app.scheduler.beat import LabelSuiteScheduler
from app.scheduler.jobs import DailyJob, build_beat_schedule
from app.scheduler.observability import install_daily_job_log
from app.scheduler.tasks import DAILY_HEARTBEAT_TASK_NAME, daily_heartbeat
from tests.support.clock import fake_utc_now, set_fake_now
from tests.support.mail import PublishSpy

OK_TASK = "tests.daily.ok"
FAIL_TASK = "tests.daily.fail"
FLAKY_TASK = "tests.daily.flaky"
SLOW_TASK = "tests.daily.slow"
JOBS = (
    DailyJob(name="job_a", task=FAIL_TASK),
    DailyJob(name="job_b", task=OK_TASK),
    DailyJob(name="flaky_job", task=FLAKY_TASK),
    DailyJob(name="slow_job", task=SLOW_TASK),
    DailyJob(name="daily_heartbeat", task=DAILY_HEARTBEAT_TASK_NAME),
)


def _settings(tmp_path: Path) -> WorkerSettings:
    return WorkerSettings(
        database_url=None,
        sqlite_path=tmp_path / "lite.db",
        redis_url="redis://127.0.0.1:1",
        resend_api_key=None,
        mail_from=None,
        celery_task_always_eager=False,
        log_level="INFO",
        daily_jobs_utc_time=time(3, 0),
    )


def _register(app: LabelSuiteCelery) -> None:
    @app.task(name=OK_TASK, ignore_result=True, shared=False)
    def ok() -> str:
        return "CANARY-result"

    @app.task(name=FAIL_TASK, ignore_result=True, shared=False)
    def fail() -> None:
        raise ValueError("CANARY-fail")

    @app.task(bind=True, name=FLAKY_TASK, ignore_result=True, max_retries=3, shared=False)
    def flaky(self: Task[Any, Any]) -> None:
        if self.request.retries == 0:
            raise self.retry(exc=ConnectionError("CANARY-retry"), countdown=60)
        raise ValueError("CANARY-daily")

    @app.task(name=SLOW_TASK, ignore_result=True, shared=False)
    def slow() -> None:
        raise TimeLimitExceeded(300)


@pytest.fixture
def app(tmp_path: Path) -> LabelSuiteCelery:
    celery_app = create_celery_app(_settings(tmp_path))
    celery_app.conf.broker_url = "memory://"
    _register(celery_app)
    install_daily_job_log(JOBS)
    return celery_app


@pytest.fixture
def output(tmp_path: Path) -> io.StringIO:
    buffer = io.StringIO()
    configure_logging(_settings(tmp_path), stream=buffer)
    return buffer


def run(app: LabelSuiteCelery, task_name: str) -> None:
    app.tasks[task_name].apply()


def lines_with(output: io.StringIO, needle: str) -> list[str]:
    return [line for line in output.getvalue().splitlines() if needle in line]


# --- 每日工作的執行結果寫成固定欄位的 log ---------------------------------------------------


def test_a_successful_daily_job_logs_started_then_succeeded(
    app: LabelSuiteCelery, output: io.StringIO
) -> None:
    run(app, OK_TASK)

    lines = lines_with(output, "dailyJob=")
    assert len(lines) == 2
    assert "level=INFO" in lines[0]
    assert lines[0].endswith("msg=dailyJob=job_b outcome=started")
    assert "level=INFO" in lines[1]
    assert re.search(r"msg=dailyJob=job_b outcome=succeeded durationMs=\d+$", lines[1])
    assert "CANARY-result" not in output.getvalue()


def test_a_retry_then_a_final_failure_log_only_the_exception_type(
    app: LabelSuiteCelery, output: io.StringIO
) -> None:
    run(app, FLAKY_TASK)

    text = output.getvalue()
    retry = lines_with(output, "outcome=retry")
    failed = lines_with(output, "dailyJob=flaky_job outcome=failed")
    assert len(retry) == 1
    assert "level=WARNING" in retry[0]
    assert retry[0].endswith("msg=dailyJob=flaky_job outcome=retry attempt=1")
    assert len(failed) == 1
    assert "level=ERROR" in failed[0]
    assert failed[0].endswith("outcome=failed attempts=2 excType=builtins.ValueError")
    for canary in ("CANARY-daily", "CANARY-retry", "Traceback"):
        assert canary not in text


def test_a_mail_task_writes_no_daily_job_line(app: LabelSuiteCelery, output: io.StringIO) -> None:
    app.tasks[mail_tasks.SEND_MAIL_TASK_NAME].apply(kwargs={"mail_id": "not-a-uuid", "payload": {}})

    assert lines_with(output, "mailId=")
    assert lines_with(output, "dailyJob=") == []


# --- 背景工作框架對每日工作的紀錄不含例外內容 --------------------------------------------------


def test_celery_trace_records_of_a_daily_job_keep_only_the_exception_type(
    app: LabelSuiteCelery, output: io.StringIO, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO)

    run(app, FLAKY_TASK)

    trace = [r for r in caplog.records if r.name == "celery.app.trace"]
    framework = lines_with(output, "logger=celery.app.trace")
    assert any("retry" in line and "excType=builtins.ConnectionError" in line for line in framework)
    assert any(
        "raised unexpected" in line and "excType=builtins.ValueError" in line for line in framework
    )
    assert all(r.exc_info is None for r in trace)
    for canary in ("CANARY-retry", "CANARY-daily", "Traceback"):
        assert canary not in output.getvalue()
        assert canary not in caplog.text


def test_celery_success_record_of_a_daily_job_is_left_as_success(
    app: LabelSuiteCelery, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO)

    run(app, DAILY_HEARTBEAT_TASK_NAME)

    trace = [r.getMessage() for r in caplog.records if r.name == "celery.app.trace"]
    assert len(trace) == 1
    assert " succeeded in " in trace[0]
    assert "retry" not in trace[0]
    assert "excType" not in trace[0]


def test_celery_trace_records_of_other_tasks_are_left_alone(
    app: LabelSuiteCelery, caplog: pytest.LogCaptureFixture
) -> None:
    @app.task(name="tests.not_daily", ignore_result=True, shared=False)
    def not_daily() -> None:
        raise ValueError("CANARY-other")

    caplog.set_level(logging.INFO)
    run(app, "tests.not_daily")

    (record,) = [r for r in caplog.records if r.name == "celery.app.trace"]
    assert "CANARY-other" in record.getMessage()


def test_a_failed_beat_publish_keeps_only_the_exception_type(
    app: LabelSuiteCelery,
    output: io.StringIO,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    PublishSpy(error=RuntimeError("CANARY-publish")).install(monkeypatch)
    app.conf.beat_schedule = build_beat_schedule(JOBS[1:2], time(3, 0), fake_utc_now)
    set_fake_now(datetime(2026, 3, 10, 2, 59, tzinfo=UTC))
    scheduler = LabelSuiteScheduler(
        app,
        lazy=True,
        schedule_filename=str(tmp_path / "beat"),
        heartbeat_path=tmp_path / "alive",
    )
    scheduler.setup_schedule()
    caplog.set_level(logging.INFO)
    try:
        set_fake_now(datetime(2026, 3, 10, 3, 0, tzinfo=UTC))
        scheduler.tick()
    finally:
        scheduler.close()

    errors = lines_with(output, "logger=celery.beat")
    errors = [line for line in errors if "level=ERROR" in line]
    assert len(errors) == 1
    assert "excType=celery.beat.SchedulingError" in errors[0]
    for canary in ("CANARY-publish", "Traceback"):
        assert canary not in output.getvalue()
        assert canary not in caplog.text


def test_an_unreachable_broker_at_the_trigger_time_logs_no_address(
    output: io.StringIO, tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    beat_app = create_celery_app(_settings(tmp_path))
    beat_app.conf.broker_connection_max_retries = 1
    _register(beat_app)
    install_daily_job_log(JOBS)
    beat_app.conf.beat_schedule = build_beat_schedule(JOBS[1:2], time(3, 0), fake_utc_now)
    set_fake_now(datetime(2026, 3, 10, 2, 59, tzinfo=UTC))
    scheduler = LabelSuiteScheduler(
        beat_app, lazy=True, schedule_filename=str(tmp_path / "beat"), heartbeat_path=tmp_path / "a"
    )
    scheduler.setup_schedule()
    caplog.set_level(logging.INFO)
    set_fake_now(datetime(2026, 3, 10, 3, 0, tzinfo=UTC))
    try:
        with pytest.raises(Exception, match=".") as raised:
            scheduler.tick()
    finally:
        scheduler.close()

    connection = [
        line for line in lines_with(output, "logger=celery.beat") if "Connection error" in line
    ]
    assert len(connection) >= 1
    assert all("excType=" in line for line in connection)
    for leak in ("127.0.0.1:1", "127.0.0.1", "Traceback", "Connection refused"):
        assert leak not in output.getvalue()
        assert leak not in caplog.text
    assert type(raised.value).__name__ == "OperationalError"


@pytest.mark.parametrize(
    ("message", "args", "label"),
    [
        (
            "beat raised exception %s: %r",
            (ValueError, ValueError("CANARY-raised")),
            "beat raised exception",
        ),
        (
            "Removing corrupted schedule file %r: %r",
            ("/CANARY/file", ValueError("CANARY-x")),
            "Removing corrupted schedule file",
        ),
    ],
)
def test_beat_records_with_an_exception_keep_only_its_type(
    app: LabelSuiteCelery, output: io.StringIO, message: str, args: tuple[object, ...], label: str
) -> None:
    try:
        raise ValueError("CANARY-attached")
    except ValueError:
        logging.getLogger("celery.beat").critical(message, *args, exc_info=True)

    (line,) = lines_with(output, "logger=celery.beat")
    assert line.endswith(f"msg={label}: excType=builtins.ValueError")
    assert "CANARY" not in output.getvalue()
    assert "Traceback" not in output.getvalue()


def test_plain_beat_records_are_left_alone(app: LabelSuiteCelery, output: io.StringIO) -> None:
    logging.getLogger("celery.beat").info("beat: Starting...")

    (line,) = lines_with(output, "logger=celery.beat")
    assert line.endswith("msg=beat: Starting...")


# --- 一支每日工作失敗不影響其他每日工作 -------------------------------------------------------


@pytest.fixture
def beat_ab(app: LabelSuiteCelery, tmp_path: Path) -> Iterator[LabelSuiteScheduler]:
    app.conf.beat_schedule = build_beat_schedule(JOBS[:2], time(3, 0), fake_utc_now)
    set_fake_now(datetime(2026, 3, 10, 2, 59, tzinfo=UTC))
    scheduler = LabelSuiteScheduler(
        app, lazy=True, schedule_filename=str(tmp_path / "beat"), heartbeat_path=tmp_path / "a"
    )
    scheduler.setup_schedule()
    yield scheduler
    scheduler.close()


def _trigger(scheduler: LabelSuiteScheduler, now: datetime) -> None:
    set_fake_now(now)
    for _ in range(3):
        scheduler.tick()


def test_one_failing_daily_job_does_not_stop_the_others(
    app: LabelSuiteCelery,
    output: io.StringIO,
    beat_ab: LabelSuiteScheduler,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    spy = PublishSpy().install(monkeypatch)

    _trigger(beat_ab, datetime(2026, 3, 10, 3, 0, tzinfo=UTC))
    for _, kwargs in list(spy.calls):
        run(app, kwargs["headers"]["task"])
    _trigger(beat_ab, datetime(2026, 3, 11, 3, 0, tzinfo=UTC))

    assert len(lines_with(output, "dailyJob=job_a outcome=failed")) == 1
    assert len(lines_with(output, "dailyJob=job_b outcome=succeeded")) == 1
    published = [kwargs["headers"]["task"] for _, kwargs in spy.calls]
    assert sorted(published) == sorted([FAIL_TASK, OK_TASK, FAIL_TASK, OK_TASK])


# --- 超過時間上限的每日工作記為失敗 ---------------------------------------------------------


def test_a_daily_job_over_its_hard_limit_is_logged_failed_once(
    app: LabelSuiteCelery, output: io.StringIO
) -> None:
    run(app, SLOW_TASK)

    failed = lines_with(output, "dailyJob=slow_job outcome=failed")
    assert len(failed) == 1
    assert "level=ERROR" in failed[0]
    assert failed[0].endswith(
        "outcome=failed attempts=1 excType=billiard.exceptions.TimeLimitExceeded"
    )
    assert lines_with(output, "dailyJob=slow_job outcome=retry") == []


# --- 示範用每日工作每天留下一行存活紀錄 -------------------------------------------------------


def _refuse_database(*_: Any, **__: Any) -> Any:
    raise AssertionError("daily_heartbeat opened a database connection")


def test_daily_heartbeat_writes_one_alive_line_and_opens_no_database(
    app: LabelSuiteCelery, output: io.StringIO, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(sqlite3, "connect", _refuse_database)
    monkeypatch.setattr(sqlalchemy, "create_engine", _refuse_database)
    monkeypatch.setattr(sqlalchemy.ext.asyncio, "create_async_engine", _refuse_database)

    run(app, DAILY_HEARTBEAT_TASK_NAME)

    alive = lines_with(output, "outcome=alive")
    assert len(alive) == 1
    assert "level=INFO" in alive[0]
    assert alive[0].endswith("msg=dailyJob=daily_heartbeat outcome=alive")
    daily = [line.split("msg=", 1)[1] for line in lines_with(output, "dailyJob=")]
    assert daily[0] == "dailyJob=daily_heartbeat outcome=started"
    assert daily[1] == "dailyJob=daily_heartbeat outcome=alive"
    assert daily[2].startswith("dailyJob=daily_heartbeat outcome=succeeded durationMs=")


def test_daily_heartbeat_takes_no_argument_keeps_no_result_and_never_retries() -> None:
    assert daily_heartbeat.name == DAILY_HEARTBEAT_TASK_NAME
    assert daily_heartbeat.ignore_result is True
    assert daily_heartbeat.max_retries == 0
    with pytest.raises(TypeError):
        daily_heartbeat.run("unexpected")  # type: ignore[call-arg]
