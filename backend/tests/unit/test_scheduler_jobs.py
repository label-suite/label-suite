"""``DailyJob`` and ``build_beat_schedule`` (daily-scheduler design D5, D6).

Spec ``daily-scheduler``: "功能登記每日工作不必改排程核心" › "名稱重複或不合格時拒絕" and
"每日工作的執行界線" › "時間上限超過 300 秒的登記被拒絕", plus the shape of the schedule
``build_beat_schedule`` hands to Celery beat.
"""

from datetime import time

import pytest
from celery.schedules import crontab

from app.scheduler.jobs import (
    DEFAULT_SOFT_TIME_LIMIT,
    MAX_TIME_LIMIT,
    DailyJob,
    build_beat_schedule,
)
from tests.support.clock import fake_utc_now

HEARTBEAT_TASK = "app.scheduler.tasks.daily_heartbeat"


def test_a_daily_job_defaults_to_270_and_300_seconds() -> None:
    job = DailyJob(name="daily_heartbeat", task=HEARTBEAT_TASK)

    assert (job.soft_time_limit, job.time_limit) == (270, 300)
    assert (DEFAULT_SOFT_TIME_LIMIT, MAX_TIME_LIMIT) == (270, 300)


@pytest.mark.parametrize("name", ["Daily-Job", "", "1job", "_job", "job-x", "a" * 65, "job\n"])
def test_a_badly_named_daily_job_is_refused_naming_it(name: str) -> None:
    with pytest.raises(ValueError, match="name") as caught:
        DailyJob(name=name, task=HEARTBEAT_TASK)

    assert repr(name) in str(caught.value)


@pytest.mark.parametrize("name", ["a", "daily_heartbeat", "a" * 64, "job_2"])
def test_a_well_named_daily_job_is_accepted(name: str) -> None:
    assert DailyJob(name=name, task=HEARTBEAT_TASK).name == name


def test_a_hard_limit_over_300_seconds_is_refused() -> None:
    with pytest.raises(ValueError, match="300 seconds"):
        DailyJob(name="long_job", task=HEARTBEAT_TASK, soft_time_limit=270, time_limit=301)


@pytest.mark.parametrize(("soft", "hard"), [(0, 300), (300, 300), (200, 100), (270, 0)])
def test_limits_must_be_positive_with_the_soft_one_below_the_hard_one(soft: int, hard: int) -> None:
    with pytest.raises(ValueError, match="limit"):
        DailyJob(name="job", task=HEARTBEAT_TASK, soft_time_limit=soft, time_limit=hard)


def test_an_empty_task_name_is_refused() -> None:
    with pytest.raises(ValueError, match="task"):
        DailyJob(name="job", task="")


def test_duplicate_names_are_refused_naming_the_duplicate() -> None:
    jobs = [DailyJob(name="dup_job", task=HEARTBEAT_TASK), DailyJob(name="dup_job", task="x.y")]

    with pytest.raises(ValueError, match="'dup_job'"):
        build_beat_schedule(jobs, time(3, 0), fake_utc_now)


def test_the_schedule_has_one_daily_crontab_per_job_on_the_default_queue() -> None:
    jobs = [
        DailyJob(name="daily_heartbeat", task=HEARTBEAT_TASK),
        DailyJob(name="other_job", task="x.other", soft_time_limit=50, time_limit=60),
    ]

    schedule = build_beat_schedule(jobs, time(3, 30), fake_utc_now)

    assert list(schedule) == ["daily_heartbeat", "other_job"]
    heartbeat = schedule["daily_heartbeat"]
    assert heartbeat["task"] == HEARTBEAT_TASK
    cron = heartbeat["schedule"]
    assert isinstance(cron, crontab)
    assert (cron.hour, cron.minute) == ({3}, {30})
    assert (cron.day_of_week, cron.day_of_month, cron.month_of_year) == (
        set(range(7)),
        set(range(1, 32)),
        set(range(1, 13)),
    )
    assert cron.nowfun is fake_utc_now
    assert heartbeat["options"] == {"queue": "default", "soft_time_limit": 270, "time_limit": 300}
    assert "expires" not in heartbeat["options"]
    assert "args" not in heartbeat
    assert "kwargs" not in heartbeat
    assert schedule["other_job"]["options"]["time_limit"] == 60
