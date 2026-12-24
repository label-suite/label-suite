"""A clean-up that cannot do everything today (spec 清理做不完或刪不掉時隔天繼續; 7.2)."""

import logging
from collections.abc import AsyncIterator
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, event
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.core.worker_db import WorkerDatabase
from app.modules.task.export_files import ExportFileStore
from app.modules.task.repository import AsyncTaskExportRepository
from app.modules.task.service import (
    ExportCleanupOutcome,
    ExportCleanupPolicy,
    TaskExportCleanupService,
)
from tests.conftest import make_test_database_settings
from tests.support.export_cleanup import (
    CountingTimer,
    batch_of,
    leave_batch,
    lock,
    move_away,
    unlock,
)
from tests.support.task_exports import (
    ExportTask,
    add_export,
    export_task,
    exports,
    private_root,
    record,
    session_of,
    stored,
)

pytestmark = pytest.mark.integration

MONTH, YEAR = timedelta(days=30), timedelta(days=367)


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return private_root(tmp_path)


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    return await export_task(audit_db)


@pytest.fixture
async def worker(task: ExportTask, tmp_path: Path) -> AsyncIterator[WorkerDatabase]:
    database = WorkerDatabase(make_test_database_settings(tmp_path))
    yield database
    database.dispose()


def _clean(
    worker: WorkerDatabase, root: Path, *, timer: Any = lambda: 0.0, **policy: Any
) -> ExportCleanupOutcome:
    with worker.session() as db:
        service = TaskExportCleanupService(
            db, root, policy=ExportCleanupPolicy(**policy), timer=timer
        )
        return service.run()


async def test_files_that_stay_do_not_hold_up_the_others(
    audit_db: AsyncSession, task: ExportTask, worker: WorkerDatabase, root: Path
) -> None:
    """Scenario: 前面刪不掉的不擋後面."""
    files = ExportFileStore(root)
    expired = sorted(
        [await add_export(audit_db, task, files, at=utc_now() - MONTH) for _ in range(6)]
    )
    stuck = [await batch_of(audit_db, root, each) for each in expired[:3]]
    for directory in stuck:
        lock(directory)

    outcomes = [_clean(worker, root, max_files=2, page_size=2) for _ in range(2)]
    refs = [(await record(audit_db, each))["artifact_ref"] is None for each in expired]
    kept = len(stored(root))
    for directory in stuck:
        unlock(directory)
    last = _clean(worker, root)

    assert [(each.files, each.failed, each.complete) for each in outcomes] == [
        (2, 3, False),
        (1, 3, False),
    ]
    assert refs == [False] * 3 + [True] * 3
    assert kept == 3
    assert (last.files, last.failed, last.complete) == (3, 0, True)
    assert stored(root) == []


async def test_a_limit_that_is_just_reached_leaves_nothing_behind(
    audit_db: AsyncSession, task: ExportTask, worker: WorkerDatabase, root: Path
) -> None:
    now = utc_now()
    for _ in range(2):
        await add_export(audit_db, task, ExportFileStore(root), at=now - MONTH)
        await add_export(audit_db, task, at=now - timedelta(hours=1))
        await add_export(audit_db, task, at=now - YEAR, failure_code="too_large")

    outcome = _clean(worker, root, max_overdue=2, max_files=2, max_records=2, page_size=1)

    assert (outcome.overdue, outcome.files, outcome.records) == (2, 2, 2)
    assert outcome.complete


async def test_the_limits_of_the_records_and_the_overdue_ones(
    audit_db: AsyncSession, task: ExportTask, worker: WorkerDatabase, root: Path
) -> None:
    now = utc_now()
    for _ in range(3):
        await add_export(audit_db, task, at=now - timedelta(hours=1))
        await add_export(audit_db, task, at=now - YEAR, failure_code="too_large")

    first, second = [_clean(worker, root, max_overdue=2, max_records=2) for _ in range(2)]

    assert (first.overdue, first.records, first.complete) == (2, 2, False)
    assert (second.overdue, second.records, second.complete) == (1, 1, True)


async def test_expired_files_wait_when_the_time_is_over(
    audit_db: AsyncSession, task: ExportTask, worker: WorkerDatabase, root: Path
) -> None:
    """Scenario: 時間到就停 (expired files)."""
    files = ExportFileStore(root)
    for _ in range(3):
        await add_export(audit_db, task, files, at=utc_now() - MONTH)

    # One reading for the start and one before each file: the third file comes too late.
    first = _clean(worker, root, timer=CountingTimer(), time_budget=timedelta(seconds=3))
    left = len(stored(root))
    second = _clean(worker, root)

    assert (first.files, first.complete, left) == (2, False, 1)
    assert (second.files, second.complete) == (1, True)


async def test_unused_files_wait_when_the_time_is_over(
    task: ExportTask, worker: WorkerDatabase, root: Path
) -> None:
    """Scenario: 時間到就停 (files without a record)."""
    for _ in range(3):
        leave_batch(root, task.task_id, 25)
    clock = CountingTimer()

    # The readings before the files are those of the start and of the empty steps.
    outcomes = []
    for budget in range(2, 30):
        clock.now = 0.0
        outcome = _clean(worker, root, timer=clock, time_budget=timedelta(seconds=budget))
        outcomes.append((outcome.orphans, outcome.complete))
        if outcome.orphans:
            break

    assert all(each == (0, False) for each in outcomes[:-1])
    assert outcomes[-1] == (1, False)
    assert len(stored(root)) == 2
    assert _clean(worker, root).orphans == 2


async def test_a_record_whose_file_stays_is_kept_and_not_seen(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    worker: WorkerDatabase,
    root: Path,
) -> None:
    """Scenario: 刪不掉檔案又滿一年."""
    old = await add_export(audit_db, task, ExportFileStore(root), at=utc_now() - YEAR)
    directory = await batch_of(audit_db, root, old)
    lock(directory)

    stuck = _clean(worker, root)
    async with session_of(migrated_engine) as db:
        seen = await AsyncTaskExportRepository(db).find(task.task_id, old, utc_now())
    kept = await exports(audit_db)
    unlock(directory)
    freed = _clean(worker, root)

    assert (stuck.files, stuck.records, stuck.failed, stuck.complete) == (0, 0, 1, False)
    assert (seen, kept) == (None, [old])
    assert (freed.files, freed.records) == (1, 1)
    assert await exports(audit_db) == []
    assert stored(root) == []


def _put_back(moved: Path, root: Path) -> None:
    moved.rename(root)


async def test_a_storage_that_is_gone_deletes_nothing_from_the_records(
    audit_db: AsyncSession, task: ExportTask, worker: WorkerDatabase, root: Path
) -> None:
    """Scenario: 儲存不能用時不當成已經刪掉."""
    now = utc_now()
    expired = await add_export(audit_db, task, ExportFileStore(root), at=now - MONTH)
    overdue = await add_export(audit_db, task, at=now - timedelta(hours=1))
    unused = leave_batch(root, task.task_id, 25)
    before = await record(audit_db, expired)
    moved = move_away(root)

    first = _clean(worker, root)
    assert await record(audit_db, expired) == before
    _put_back(moved, root)
    second = _clean(worker, root)

    assert (first.overdue, first.files, first.orphans, first.complete) == (1, 0, 0, False)
    assert first.failed == 2
    assert (await record(audit_db, overdue))["failure_code"] == "overdue"
    assert (second.files, second.orphans, second.complete) == (1, 1, True)
    assert not unused.exists()


@pytest.mark.parametrize(
    ("failing", "done"),
    [
        ("UPDATE task_export SET completed_at", (0, 1, 1, 1)),
        ("UPDATE task_export SET artifact_ref", (1, 0, 1, 1)),
        ("DELETE FROM task_export", (1, 1, 0, 1)),
        ("SELECT task_export.artifact_ref", (1, 1, 1, 0)),
    ],
)
async def test_a_step_the_database_fails_does_not_stop_the_others(
    audit_db: AsyncSession,
    task: ExportTask,
    worker: WorkerDatabase,
    root: Path,
    failing: str,
    done: tuple[int, int, int, int],
) -> None:
    """Scenario: 其中一步資料庫出錯."""
    now = utc_now()
    await add_export(audit_db, task, ExportFileStore(root), at=now - MONTH)
    await add_export(audit_db, task, at=now - timedelta(hours=1))
    await add_export(audit_db, task, at=now - YEAR, failure_code="too_large")
    leave_batch(root, task.task_id, 25)
    hit: list[str] = []

    def refuse(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if " ".join(statement.split()).startswith(failing):
            hit.append(statement)
            raise OperationalError("CANARY", {}, Exception("CANARY-database"))

    event.listen(Engine, "before_cursor_execute", refuse)
    try:
        first = _clean(worker, root)
    finally:
        event.remove(Engine, "before_cursor_execute", refuse)
    second = _clean(worker, root)

    assert len(hit) == 1
    assert (first.overdue, first.files, first.records, first.orphans) == done
    assert isinstance(first.error, OperationalError)
    assert not first.complete
    assert "CANARY" not in repr(first)
    assert (second.error, second.complete) == (None, True)


async def test_the_log_names_what_stayed_and_nothing_else(
    audit_db: AsyncSession,
    task: ExportTask,
    worker: WorkerDatabase,
    root: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 清理的紀錄只有計數 (the line of a file that stayed)."""
    files = ExportFileStore(root)
    expired = [await add_export(audit_db, task, files, at=utc_now() - MONTH) for _ in range(4)]
    directory = await batch_of(audit_db, root, expired[0])
    ref = (await record(audit_db, expired[0]))["artifact_ref"]
    lock(directory)

    with caplog.at_level(logging.DEBUG, logger="app"):
        outcome = _clean(worker, root)
    unlock(directory)

    [entry] = [each for each in caplog.records if each.name.startswith("app.")]
    assert (entry.levelname, entry.getMessage()) == (
        "WARNING",
        f"export {expired[0]} file not deleted",
    )
    assert ref not in caplog.text
    assert (outcome.files, outcome.failed) == (3, 1)
