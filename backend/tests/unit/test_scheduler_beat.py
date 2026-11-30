"""``LabelSuiteScheduler`` driven tick by tick on a fake clock (daily-scheduler design D2, D5).

Spec ``daily-scheduler``: "每天在設定的 UTC 時刻觸發每一支已登記的每日工作" › "以假時鐘驅動，
每日工作在設定時刻被觸發一次" and "預設時刻是 18:00 UTC"; "每日工作的執行界線" › "每日工作帶上
時間上限送出"; the three scenarios of "停機跨過觸發時刻後補觸發一次"; and the start-up line
of "排程啟動時寫出啟用紀錄". The app's broker is ``memory://`` (``Scheduler.producer``
really connects) and ``PublishSpy`` records every publish, so nothing reaches Redis and
no real time passes. Every task a test schedules is registered on the test app with
``ignore_result=True``, as a real daily job must be: an unknown task name would make
Celery subscribe to its result in Redis.
"""

import logging
import os
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime, time, timedelta
from pathlib import Path
from typing import Any

import pytest

from app.core.celery_app import LabelSuiteCelery, create_celery_app
from app.core.config import WorkerSettings, load_settings
from app.scheduler.beat import HEARTBEAT_PATH, LabelSuiteScheduler
from app.scheduler.jobs import DailyJob, build_beat_schedule
from tests.support.clock import fake_utc_now, set_fake_now
from tests.support.mail import PublishSpy

HEARTBEAT_TASK = "tests.scheduler.heartbeat_probe"
SECOND_TASK = "tests.scheduler.second_probe"
HEARTBEAT = DailyJob(name="daily_heartbeat", task=HEARTBEAT_TASK)
DAY = datetime(2026, 3, 10, tzinfo=UTC)


def at(hour: int, minute: int, second: int = 0, days: int = 0) -> datetime:
    return DAY + timedelta(days=days, hours=hour, minutes=minute, seconds=second)


def _noop() -> None:
    return None


def make_app(
    tmp_path: Path, trigger: time = time(3, 0), jobs: Sequence[DailyJob] = (HEARTBEAT,)
) -> LabelSuiteCelery:
    settings = WorkerSettings(
        database_url=None,
        sqlite_path=tmp_path / "lite.db",
        redis_url="redis://127.0.0.1:1",
        resend_api_key=None,
        mail_from=None,
        celery_task_always_eager=False,
        log_level="INFO",
        daily_jobs_utc_time=trigger,
    )
    app = create_celery_app(settings)
    app.conf.broker_url = "memory://"
    for job in jobs:
        app.task(name=job.task, ignore_result=True, shared=False)(_noop)
    app.conf.beat_schedule = build_beat_schedule(jobs, trigger, fake_utc_now)
    return app


def start(app: LabelSuiteCelery, tmp_path: Path) -> LabelSuiteScheduler:
    scheduler = LabelSuiteScheduler(
        app,
        lazy=True,
        schedule_filename=str(tmp_path / "celerybeat-schedule"),
        heartbeat_path=tmp_path / "beat.alive",
    )
    scheduler.setup_schedule()
    return scheduler


def published_tasks(spy: PublishSpy) -> list[str]:
    return [kwargs["headers"]["task"] for _, kwargs in spy.calls]


@pytest.fixture
def spy(monkeypatch: pytest.MonkeyPatch) -> PublishSpy:
    return PublishSpy().install(monkeypatch)


@pytest.fixture
def schedulers() -> Iterator[list[LabelSuiteScheduler]]:
    opened: list[LabelSuiteScheduler] = []
    yield opened
    for scheduler in opened:
        scheduler.close()


def step(scheduler: LabelSuiteScheduler, spy: PublishSpy, now: datetime) -> int:
    """Move the fake clock to ``now``, let beat check once, return how many were published."""
    before = len(spy.calls)
    set_fake_now(now)
    scheduler.tick()
    return len(spy.calls) - before


def test_a_daily_job_is_published_once_at_the_trigger_time_and_again_next_day(
    tmp_path: Path, spy: PublishSpy, schedulers: list[LabelSuiteScheduler]
) -> None:
    set_fake_now(at(2, 59))
    scheduler = start(make_app(tmp_path), tmp_path)
    schedulers.append(scheduler)

    counts = [
        step(scheduler, spy, at(2, 59)),
        step(scheduler, spy, at(3, 0)),
        step(scheduler, spy, at(3, 0, 30)),
        step(scheduler, spy, at(3, 0, days=1)),
    ]

    assert counts == [0, 1, 0, 1]
    assert published_tasks(spy) == [HEARTBEAT_TASK, HEARTBEAT_TASK]
    for body, kwargs in spy.calls:
        args, kwargs_of_task, _ = body
        assert list(args) == []
        assert kwargs_of_task == {}
        assert kwargs["routing_key"] == "default"


def test_the_default_trigger_time_is_18_00_utc(
    tmp_path: Path,
    spy: PublishSpy,
    schedulers: list[LabelSuiteScheduler],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("DAILY_JOBS_UTC_TIME", raising=False)
    trigger = load_settings(WorkerSettings).daily_jobs_utc_time
    set_fake_now(at(17, 59))
    scheduler = start(make_app(tmp_path, trigger), tmp_path)
    schedulers.append(scheduler)

    assert trigger == time(18, 0)
    assert [step(scheduler, spy, at(17, 59)), step(scheduler, spy, at(18, 0))] == [0, 1]


def test_a_daily_job_is_published_with_its_time_limits_and_no_expiry(
    tmp_path: Path, spy: PublishSpy, schedulers: list[LabelSuiteScheduler]
) -> None:
    set_fake_now(at(2, 59))
    scheduler = start(make_app(tmp_path), tmp_path)
    schedulers.append(scheduler)

    step(scheduler, spy, at(3, 0))

    ((_, kwargs),) = spy.calls
    assert kwargs["routing_key"] == "default"
    assert list(kwargs["headers"]["timelimit"]) == [300, 270]
    assert kwargs["headers"]["expires"] is None


def test_every_registered_job_is_published_as_its_own_message(
    tmp_path: Path, spy: PublishSpy, schedulers: list[LabelSuiteScheduler]
) -> None:
    jobs = (HEARTBEAT, DailyJob(name="second_job", task=SECOND_TASK))
    set_fake_now(at(2, 59))
    scheduler = start(make_app(tmp_path, jobs=jobs), tmp_path)
    schedulers.append(scheduler)

    set_fake_now(at(3, 0))
    for _ in range(4):
        scheduler.tick()

    assert sorted(published_tasks(spy)) == sorted([HEARTBEAT_TASK, SECOND_TASK])


# --- catching up after downtime (停機跨過觸發時刻後補觸發一次) -----------------------------


def run_once_on(tmp_path: Path, spy: PublishSpy, day_offset: int) -> None:
    """Leave a state file recording a publish at 03:00 on ``DAY + day_offset``."""
    set_fake_now(at(2, 59, days=day_offset))
    scheduler = start(make_app(tmp_path), tmp_path)
    try:
        assert step(scheduler, spy, at(3, 0, days=day_offset)) == 1
    finally:
        scheduler.close()


def test_a_restart_after_missed_days_publishes_once_then_daily(
    tmp_path: Path, spy: PublishSpy, schedulers: list[LabelSuiteScheduler]
) -> None:
    run_once_on(tmp_path, spy, day_offset=-2)
    set_fake_now(at(5, 0))
    scheduler = start(make_app(tmp_path), tmp_path)
    schedulers.append(scheduler)

    counts = [
        step(scheduler, spy, at(5, 0)),
        step(scheduler, spy, at(5, 0, 1)),
        step(scheduler, spy, at(3, 0, days=1)),
    ]

    assert counts == [1, 0, 1]


def test_a_restart_after_todays_publish_publishes_nothing(
    tmp_path: Path, spy: PublishSpy, schedulers: list[LabelSuiteScheduler]
) -> None:
    run_once_on(tmp_path, spy, day_offset=0)
    set_fake_now(at(5, 0))
    scheduler = start(make_app(tmp_path), tmp_path)
    schedulers.append(scheduler)

    assert [step(scheduler, spy, at(5, 0)), step(scheduler, spy, at(23, 59))] == [0, 0]


def test_a_first_start_after_the_trigger_time_waits_for_the_next_day(
    tmp_path: Path, spy: PublishSpy, schedulers: list[LabelSuiteScheduler]
) -> None:
    set_fake_now(at(5, 0))
    scheduler = start(make_app(tmp_path), tmp_path)
    schedulers.append(scheduler)

    counts = [
        step(scheduler, spy, at(5, 0)),
        step(scheduler, spy, at(2, 59, days=1)),
        step(scheduler, spy, at(3, 0, days=1)),
    ]

    assert counts == [0, 0, 1]


def test_the_catch_up_relies_on_no_cron_starting_deadline(tmp_path: Path) -> None:
    assert make_app(tmp_path).conf.beat_cron_starting_deadline is None


# --- start-up line and liveness file ---------------------------------------------------


def test_the_enabled_line_is_written_by_setup_not_by_construction(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    jobs = (HEARTBEAT, DailyJob(name="second_job", task=SECOND_TASK))
    app = make_app(tmp_path, time(4, 5), jobs)
    set_fake_now(at(1, 0))
    caplog.set_level(logging.INFO)

    scheduler = LabelSuiteScheduler(
        app, lazy=True, schedule_filename=str(tmp_path / "celerybeat-schedule")
    )
    assert not [r for r in caplog.records if "scheduler=" in r.getMessage()]
    scheduler.setup_schedule()
    scheduler.close()

    lines = [r for r in caplog.records if "scheduler=" in r.getMessage()]
    assert [(r.levelno, r.getMessage()) for r in lines] == [
        (logging.INFO, "scheduler=enabled at=04:05Z jobs=daily_heartbeat,second_job")
    ]


def test_every_tick_refreshes_the_liveness_file(
    tmp_path: Path, spy: PublishSpy, schedulers: list[LabelSuiteScheduler]
) -> None:
    set_fake_now(at(1, 0))
    scheduler = start(make_app(tmp_path), tmp_path)
    schedulers.append(scheduler)
    alive = tmp_path / "beat.alive"
    assert not alive.exists()

    scheduler.tick()
    first = alive.stat().st_mtime_ns
    _touch_in_the_past(alive)
    scheduler.tick()

    assert alive.stat().st_mtime_ns >= first


def test_the_liveness_file_defaults_to_tmp(tmp_path: Path) -> None:
    scheduler = LabelSuiteScheduler(
        make_app(tmp_path), lazy=True, schedule_filename=str(tmp_path / "s")
    )

    assert Path("/tmp/label-suite-beat.alive") == HEARTBEAT_PATH  # noqa: S108
    assert scheduler.heartbeat_path == HEARTBEAT_PATH


def _touch_in_the_past(path: Path) -> None:
    stat: Any = path.stat()
    os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns - 10**12))
