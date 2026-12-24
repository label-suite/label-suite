"""The daily clean-up of the exports (spec 每天清掉停止下載的檔案與滿一年的記錄; 7.1)."""

import asyncio
import uuid
from collections.abc import AsyncIterator
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from anyio import CapacityLimiter
from sqlalchemy import Engine, event, func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.core.authz import AccessGrant
from app.core.clock import utc_now
from app.core.worker_db import WorkerDatabase
from app.modules.task.errors import TaskExportExpiredError
from app.modules.task.export_files import ExportFileStore
from app.modules.task.models import TaskExportRun
from app.modules.task.service import (
    ExportCleanupOutcome,
    TaskExportCleanupService,
    TaskExportDownloadService,
)
from tests.conftest import make_test_database_settings
from tests.support.export_cleanup import age, batch_of, leave_batch
from tests.support.export_states import add_former_leader
from tests.support.task_exports import (
    BODY,
    ExportTask,
    add_export,
    audits,
    export_task,
    exports,
    grant_of,
    private_root,
    record,
    session_of,
    stored,
)

pytestmark = pytest.mark.integration

MONTH, YEAR = timedelta(days=30), timedelta(days=367)
NOTHING = ExportCleanupOutcome(overdue=0, files=0, records=0, orphans=0, failed=0, complete=True)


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


def _clean(worker: WorkerDatabase, root: Path) -> ExportCleanupOutcome:
    with worker.session() as db:
        return TaskExportCleanupService(db, root).run()


async def _audited(db: AsyncSession, task: ExportTask, export_ids: list[uuid.UUID]) -> None:
    """Record that each of the exports was made."""
    for export_id in export_ids:
        entry = AuditEntry(
            action="task_export.created",
            target_type="task_export",
            target_id=str(export_id),
            actor=AuditActor.user(task.leader, "user"),
            task_id=task.task_id,
            details={"format": "json", "row_count": 1},
        )
        AuditRecorder().record(db, entry)
    await db.commit()


async def test_every_state_is_cleaned_up_once(
    audit_db: AsyncSession, task: ExportTask, worker: WorkerDatabase, root: Path
) -> None:
    """Scenario: 每日清掉到期的檔案與滿一年的記錄."""
    db, files, now = audit_db, ExportFileStore(root), utc_now()
    former = await add_former_leader(db, task, "former@example.com")
    fresh = await add_export(db, task, files)
    revoked = await add_export(db, task, files, requested_by=former)
    expired = await add_export(db, task, files, at=now - MONTH)
    stopped = await add_export(db, task, files, source_deleted=True)
    old = await add_export(db, task, files, at=now - YEAR)
    old_failure = await add_export(db, task, failure_code="too_large", at=now - YEAR)
    overdue = await add_export(db, task, at=now - timedelta(hours=1))
    everything = [fresh, revoked, expired, stopped, old, old_failure, overdue]
    await _audited(db, task, everything)
    before = {each: await record(db, each) for each in everything}

    first = _clean(worker, root)
    after = {each: await record(db, each) for each in await exports(db)}
    kept = stored(root)
    second = _clean(worker, root)

    assert first == ExportCleanupOutcome(
        overdue=1, files=3, records=2, orphans=0, failed=0, complete=True
    )
    assert set(after) == {fresh, revoked, expired, stopped, overdue}
    for untouched in (fresh, revoked):
        assert after[untouched] == before[untouched]
    for cleared in (expired, stopped):
        assert after[cleared] == before[cleared] | {"artifact_ref": None}
    assert (after[overdue]["status"], after[overdue]["failure_code"]) == ("failed", "overdue")
    assert len(kept) == 2
    assert await db.scalar(select(func.count()).select_from(TaskExportRun)) == 5
    assert second == NOTHING
    assert {each: await record(db, each) for each in await exports(db)} == after
    assert stored(root) == kept
    assert len(await audits(db)) == 7


async def _download(
    engine: AsyncEngine, task: ExportTask, root: Path, export_id: uuid.UUID
) -> bytes:
    """Download an export through the service, with nothing in the way."""

    async def yes() -> bool:
        return True

    async def again() -> AccessGrant:
        return grant_of(task)

    async with session_of(engine) as db:
        service = TaskExportDownloadService(db, ExportFileStore(root), CapacityLimiter(2))
        found = await service.open(grant_of(task), str(export_id), yes, again)
    assert found is not None
    with found.stream as stream:
        return stream.read()


async def test_a_run_that_stops_after_deleting_a_file_is_carried_on(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    worker: WorkerDatabase,
    root: Path,
) -> None:
    """Scenario: 刪檔之後中斷."""
    expired = await add_export(audit_db, task, ExportFileStore(root), at=utc_now() - MONTH)
    before = await record(audit_db, expired)

    def stop(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if statement.startswith("UPDATE task_export SET artifact_ref"):
            raise KeyboardInterrupt

    event.listen(Engine, "before_cursor_execute", stop)
    try:
        with pytest.raises(KeyboardInterrupt):
            _clean(worker, root)
    finally:
        event.remove(Engine, "before_cursor_execute", stop)

    assert stored(root) == []
    assert await record(audit_db, expired) == before
    with pytest.raises(TaskExportExpiredError):
        await _download(migrated_engine, task, root, expired)

    assert _clean(worker, root).files == 1
    assert (await record(audit_db, expired))["artifact_ref"] is None


async def test_only_old_files_without_a_record_are_deleted(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    worker: WorkerDatabase,
    root: Path,
) -> None:
    """Scenario: 清掉中斷留下的檔案."""
    ready = await add_export(audit_db, task, ExportFileStore(root))
    used = await batch_of(audit_db, root, ready)
    age(used, 25)
    unfinished = leave_batch(root, task.task_id, 25, published=False)
    unused = leave_batch(root, task.task_id, 25)
    gone_task = leave_batch(root, uuid.uuid4(), 25)
    recent = leave_batch(root, task.task_id, 23)
    foreign = leave_batch(root, task.task_id, 25, namespace="dataset-source")

    outcome = _clean(worker, root)

    assert (outcome.orphans, outcome.complete) == (3, True)
    assert [each.exists() for each in (unfinished, unused, gone_task)] == [False] * 3
    assert [each.exists() for each in (used, recent, foreign)] == [True] * 3
    assert await _download(migrated_engine, task, root, ready) == BODY


async def test_two_runs_at_once_end_as_one(
    audit_db: AsyncSession, task: ExportTask, worker: WorkerDatabase, root: Path
) -> None:
    """Scenario: 兩個清理同時跑.

    When both delete the same directory at the same moment, one of them counts it as failed; the
    other one has finished the job, so nothing is left.
    """
    db, files, now = audit_db, ExportFileStore(root), utc_now()
    expired = [await add_export(db, task, files, at=now - MONTH) for _ in range(6)]
    overdue = [await add_export(db, task, at=now - timedelta(hours=1)) for _ in range(6)]
    for _ in range(6):
        await add_export(db, task, files, at=now - YEAR)
        leave_batch(root, task.task_id, 25)

    outcomes = await asyncio.gather(
        *(asyncio.to_thread(_clean, worker, root) for _ in range(2)), return_exceptions=True
    )

    assert all(isinstance(each, ExportCleanupOutcome) and each.error is None for each in outcomes)
    rows = {each: await record(db, each) for each in await exports(db)}
    assert set(rows) == {*expired, *overdue}
    assert all(rows[each]["artifact_ref"] is None for each in expired)
    assert {rows[each]["failure_code"] for each in overdue} == {"overdue"}
    assert stored(root) == []
    assert _clean(worker, root) == NOTHING
