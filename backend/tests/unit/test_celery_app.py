"""Unit tests for ``app.core.celery_app`` (email-celery-worker design D5, D6, D10).

Covers the Celery configuration ``create_celery_app`` builds and spec ``mail-delivery``
"非 JSON 編碼的工作被拒絕": the serializer settings allow JSON only, and kombu, decoding
with exactly those settings, refuses a pickle payload. Nothing is sent and no broker is
needed.

Also covers spec ``worker-database`` on the app side (worker-db-session design D1, D4, D6):

- "不帶資料庫設定的行程建立 Celery app 時不連資料庫"
- "傳入不是平台建立的 Celery app 時以組裝錯誤拒絕"
- "第一次使用才建立引擎，之後重用"
- "worker 行程結束時釋放資料庫連線"
- "從未使用過資料庫的行程結束，以及重複釋放"

Every database here is a Lite-tier file under ``tmp_path``.
"""

import pickle
from collections.abc import Iterator
from pathlib import Path

import pytest
from celery import Celery, signals
from kombu.exceptions import ContentDisallowed, OperationalError
from kombu.serialization import loads, prepare_accept_content
from redis.exceptions import RedisError
from sqlalchemy import text

from app.core.celery_app import (
    QUEUE_DEFAULT,
    QUEUE_ERRORS,
    QUEUE_SCORING,
    LabelSuiteCelery,
    create_celery_app,
    database_of,
    worker_session,
)
from app.core.config import WorkerSettings
from app.core.worker_db import WorkerDatabase


def _settings(tmp_path: Path, **overrides: object) -> WorkerSettings:
    values: dict[str, object] = {
        "database_url": None,
        "sqlite_path": tmp_path / "lite.db",
        "redis_url": "redis://redis:6379",
        "resend_api_key": None,
        "mail_from": None,
        "celery_task_always_eager": False,
        "log_level": "INFO",
    }
    values.update(overrides)
    return WorkerSettings.model_validate(values)


def test_queues_are_default_and_scoring_with_default_as_the_default(tmp_path: Path) -> None:
    conf = create_celery_app(_settings(tmp_path)).conf

    assert (QUEUE_DEFAULT, QUEUE_SCORING) == ("default", "scoring")
    assert {queue.name for queue in conf.task_queues} == {"default", "scoring"}
    assert conf.task_default_queue == "default"


def test_broker_and_result_backend_come_from_redis_url(tmp_path: Path) -> None:
    conf = create_celery_app(_settings(tmp_path)).conf

    assert conf.broker_url == "redis://redis:6379/0"
    assert conf.result_backend == "redis://redis:6379/1"


def test_serialization_is_json_only(tmp_path: Path) -> None:
    conf = create_celery_app(_settings(tmp_path)).conf

    assert conf.task_serializer == "json"
    assert conf.result_serializer == "json"
    assert list(conf.accept_content) == ["json"]
    assert list(conf.result_accept_content) == ["json"]


def test_a_pickle_payload_is_refused_under_the_configured_accept_list(tmp_path: Path) -> None:
    conf = create_celery_app(_settings(tmp_path)).conf
    payload = pickle.dumps({"mail_id": "x"})

    with pytest.raises(ContentDisallowed):
        loads(
            payload,
            "application/x-python-serialize",
            "binary",
            accept=prepare_accept_content(conf.accept_content),
        )


def test_results_expire_after_a_day_and_publishing_fails_fast(tmp_path: Path) -> None:
    conf = create_celery_app(_settings(tmp_path)).conf

    assert conf.result_expires == 86400
    assert conf.broker_transport_options == {"socket_connect_timeout": 2, "socket_timeout": 2}
    assert conf.task_publish_retry_policy == {
        "max_retries": 2,
        "interval_start": 0,
        "interval_step": 0.5,
        "interval_max": 1,
    }


@pytest.mark.parametrize("eager", [True, False])
def test_eager_follows_the_setting_and_never_propagates(tmp_path: Path, eager: bool) -> None:
    conf = create_celery_app(_settings(tmp_path, celery_task_always_eager=eager)).conf

    assert conf.task_always_eager is eager
    assert conf.task_eager_propagates is False


def test_celery_does_not_take_over_the_root_logger(tmp_path: Path) -> None:
    conf = create_celery_app(_settings(tmp_path)).conf

    assert conf.worker_hijack_root_logger is False


def test_building_the_app_twice_leaves_one_logging_receiver(tmp_path: Path) -> None:
    before = len(signals.setup_logging.receivers or [])
    create_celery_app(_settings(tmp_path))
    create_celery_app(_settings(tmp_path))

    assert len(signals.setup_logging.receivers or []) <= before + 1
    assert signals.setup_logging.receivers


def test_the_app_includes_no_task_module(tmp_path: Path) -> None:
    app = create_celery_app(_settings(tmp_path))

    assert not app.conf.include


def test_the_app_runs_on_utc_and_beat_wakes_at_least_once_a_minute(tmp_path: Path) -> None:
    conf = create_celery_app(_settings(tmp_path)).conf

    assert conf.timezone == "UTC"
    assert conf.enable_utc is True
    assert conf.beat_max_loop_interval == 60
    assert not conf.beat_schedule
    assert conf.beat_cron_starting_deadline is None


# --- the worker's database (worker-db-session) ------------------------------------------


@pytest.fixture
def lite_app(tmp_path: Path) -> Iterator[LabelSuiteCelery]:
    """Yield an app on a Lite-tier file in a directory that does not exist yet."""
    app = create_celery_app(_settings(tmp_path, sqlite_path=tmp_path / "missing" / "lite.db"))
    try:
        yield app
    finally:
        _database(app).dispose()


def _database(app: Celery) -> WorkerDatabase:
    database = database_of(app)
    assert database is not None
    return database


def _use(app: Celery) -> None:
    with worker_session(app) as db:
        db.execute(text("SELECT 1"))


@pytest.mark.parametrize("database_url", [None, "postgresql://u:pw@127.0.0.1:1/x"])
def test_building_the_app_opens_no_database_and_creates_no_directory(
    tmp_path: Path, database_url: str | None
) -> None:
    sqlite_path = tmp_path / "missing" / "lite.db"

    app = create_celery_app(_settings(tmp_path, database_url=database_url, sqlite_path=sqlite_path))

    assert isinstance(database_of(app), WorkerDatabase)
    assert _database(app).engine is None
    assert not sqlite_path.parent.exists()


def test_another_celery_app_has_no_database_and_worker_session_refuses_it() -> None:
    other = Celery("other", set_as_current=False)

    assert database_of(other) is None
    with pytest.raises(RuntimeError, match="create_celery_app"), worker_session(other):
        pytest.fail("worker_session must not yield for a foreign app")


def test_the_first_worker_session_builds_the_engine_and_later_ones_reuse_it(
    lite_app: LabelSuiteCelery,
) -> None:
    assert _database(lite_app).engine is None

    with worker_session(lite_app) as first:
        first.execute(text("SELECT 1"))
    engine = _database(lite_app).engine
    with worker_session(lite_app) as second:
        second.execute(text("SELECT 1"))

    assert engine is not None
    assert _database(lite_app).engine is engine
    assert first is not second
    assert engine.pool.checkedout() == 0  # type: ignore[attr-defined]


@pytest.mark.parametrize(
    "signal", [signals.worker_process_shutdown, signals.worker_shutdown], ids=lambda s: s.name
)
def test_a_worker_shutdown_signal_releases_the_database(
    lite_app: LabelSuiteCelery, signal: signals.Signal
) -> None:
    _use(lite_app)
    engine = _database(lite_app).engine
    assert engine is not None

    signal.send(sender=None)

    assert _database(lite_app).engine is None


@pytest.mark.parametrize(
    "signal", [signals.worker_process_shutdown, signals.worker_shutdown], ids=lambda s: s.name
)
def test_a_shutdown_signal_with_nothing_built_does_nothing_even_twice(
    lite_app: LabelSuiteCelery, tmp_path: Path, signal: signals.Signal
) -> None:
    signal.send(sender=None)
    signal.send(sender=None)

    assert _database(lite_app).engine is None
    assert not (tmp_path / "missing").exists()


def test_building_the_app_twice_leaves_one_disposal_receiver_per_signal(tmp_path: Path) -> None:
    before = {
        signal.name: len(signal.receivers or [])
        for signal in (signals.worker_process_shutdown, signals.worker_shutdown)
    }
    first = create_celery_app(_settings(tmp_path))
    second = create_celery_app(_settings(tmp_path))
    _use(first)
    _use(second)
    try:
        for signal in (signals.worker_process_shutdown, signals.worker_shutdown):
            assert len(signal.receivers or []) <= before[signal.name] + 1
        signals.worker_shutdown.send(sender=None)
        assert _database(second).engine is None
        assert _database(first).engine is not None
    finally:
        _database(first).dispose()
        _database(second).dispose()


def test_queue_errors_are_exactly_the_broker_unreachable_types() -> None:
    assert set(QUEUE_ERRORS) == {OperationalError, RedisError, OSError}
