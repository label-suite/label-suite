"""The daily clean-up of the exports (spec 每天清掉停止下載的檔案與滿一年的記錄; 7.1)."""

import asyncio
import uuid
from collections.abc import AsyncIterator
from dataclasses import replace
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from anyio import CapacityLimiter
from sqlalchemy import Engine, event, func, insert, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.core.authz import AccessGrant
from app.core.clock import utc_now
from app.core.worker_db import WorkerDatabase
from app.modules.task.errors import TaskExportExpiredError
from app.modules.task.export_files import ExportFileStore
from app.modules.task.models import TaskExport, TaskExportRun
from app.modules.task.repository import TaskExportCleanupRepository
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
    archive,
    audits,
    export_task,
    exports,
    grant_of,
    private_root,
    record,
    session_of,
    stored,
    unarchive,
)
from tests.support.task_lock import until_one_waits
from tests.support.thread_pause import held_at, meeting_at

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
    closed = await export_task(db, "archived")
    archived = await add_export(db, closed, files)
    await archive(db, closed)
    fresh = await add_export(db, task, files)
    revoked = await add_export(db, task, files, requested_by=former)
    expired = await add_export(db, task, files, at=now - MONTH)
    stopped = await add_export(db, task, files, source_deleted=True)
    old = await add_export(db, task, files, at=now - YEAR)
    old_failure = await add_export(db, task, failure_code="too_large", at=now - YEAR)
    overdue = await add_export(db, task, at=now - timedelta(hours=1))
    everything = [fresh, revoked, archived, expired, stopped, old, old_failure, overdue]
    await _audited(db, task, everything)
    before = {each: await record(db, each) for each in everything}

    first = _clean(worker, root)
    after, kept = {each: await record(db, each) for each in await exports(db)}, stored(root)
    second = _clean(worker, root)

    assert first == ExportCleanupOutcome(
        overdue=1, files=3, records=2, orphans=0, failed=0, complete=True
    )
    assert set(after) == {fresh, revoked, archived, expired, stopped, overdue}
    for untouched in (fresh, revoked, archived):
        assert after[untouched] == before[untouched]
    for cleared in (expired, stopped):
        assert after[cleared] == before[cleared] | {"artifact_ref": None}
    assert (after[overdue]["status"], after[overdue]["failure_code"]) == ("failed", "overdue")
    assert len(kept) == 3
    assert await db.scalar(select(func.count()).select_from(TaskExportRun)) == 6
    assert second == NOTHING
    assert {each: await record(db, each) for each in await exports(db)} == after
    assert stored(root) == kept
    assert len(await audits(db)) == 8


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


async def _two_runs(
    engine: AsyncEngine, worker: WorkerDatabase, root: Path, stop_after: str
) -> list[ExportCleanupOutcome]:
    """Run twice, the second waiting for a row the first has changed and not committed.

    SQLite has one writer at a time, so there the second run comes after the first.
    """
    if engine.dialect.name == "sqlite":
        return [_clean(worker, root), _clean(worker, root)]
    async with asyncio.timeout(60):
        async with held_at(stop_after, after=True) as held:
            first = asyncio.create_task(asyncio.to_thread(_clean, worker, root))
            await held.reached.wait()
            second = asyncio.create_task(asyncio.to_thread(_clean, worker, root))
            await until_one_waits(engine)
            assert not first.done()
            assert not second.done()
            held.go_on.set()
            return [await first, await second]


@pytest.mark.parametrize("step", ["overdue", "files", "records"])
async def test_two_runs_at_once_end_as_one(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    worker: WorkerDatabase,
    root: Path,
    step: str,
) -> None:
    """Scenario: 兩個清理同時跑: overlapping in each of the steps that change records.

    There is one export for the step at hand and nothing else, so that after the overlap nothing
    is left on which the two could meet by chance.
    """
    now = utc_now()
    if step == "overdue":
        export_id = await add_export(audit_db, task, at=now - timedelta(hours=1))
        stop_after = "UPDATE task_export SET completed_at"
    elif step == "files":
        export_id = await add_export(audit_db, task, ExportFileStore(root), at=now - MONTH)
        stop_after = "UPDATE task_export SET artifact_ref"
    else:
        export_id = await add_export(audit_db, task, at=now - YEAR, failure_code="too_large")
        stop_after = "DELETE FROM task_export"

    outcomes = await _two_runs(migrated_engine, worker, root, stop_after)

    assert outcomes == [replace(NOTHING, **{step: 1}), NOTHING]
    assert stored(root) == []
    if step == "records":
        assert await exports(audit_db) == []
    else:
        row = await record(audit_db, export_id)
        assert (row["failure_code"], row["artifact_ref"]) == (
            "overdue" if step == "overdue" else None,
            None,
        )
    assert _clean(worker, root) == NOTHING


async def test_two_runs_that_found_the_same_unused_file_end_as_one(
    task: ExportTask, worker: WorkerDatabase, root: Path
) -> None:
    """Scenario: 兩個清理同時跑: both have listed the file before either deletes it.

    When both delete the directory at the same moment, one may count it as failed; the other one
    has finished the job.
    """
    directory = leave_batch(root, task.task_id, 25)

    with meeting_at("SELECT task_export.artifact_ref"):
        outcomes = await asyncio.gather(
            *(asyncio.to_thread(_clean, worker, root) for _ in range(2))
        )

    assert all(each.error is None for each in outcomes)
    assert sum(each.orphans for each in outcomes) >= 1
    assert not directory.exists()
    assert _clean(worker, root) == NOTHING


@pytest.mark.parametrize("when", ["before", "during", "after"])
async def test_an_export_of_an_archived_task_is_kept(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    worker: WorkerDatabase,
    root: Path,
    when: str,
) -> None:
    """Scenario: 封存解除之後又能下載: until it expires, archiving costs neither file nor record."""
    fresh = await add_export(audit_db, task, ExportFileStore(root))
    age(await batch_of(audit_db, root, fresh), 25)
    before, kept = await record(audit_db, fresh), stored(root)

    if when == "before":
        await archive(audit_db, task)
    if when == "during":
        async with held_at("SELECT task_export.id, task_export.task_id") as held:
            running = asyncio.create_task(asyncio.to_thread(_clean, worker, root))
            await asyncio.wait_for(held.reached.wait(), 30)
            await archive(audit_db, task)
            held.go_on.set()
            outcome = await running
    else:
        outcome = _clean(worker, root)
    if when == "after":
        await archive(audit_db, task)
    again = _clean(worker, root)

    assert outcome == again == NOTHING
    assert await record(audit_db, fresh) == before
    assert stored(root) == kept
    await unarchive(audit_db, task)
    assert await _download(migrated_engine, task, root, fresh) == BODY


async def test_only_the_references_of_the_files_at_hand_are_read(
    audit_db: AsyncSession, task: ExportTask, worker: WorkerDatabase, root: Path
) -> None:
    """A task may have any number of exports; the run reads no more than it has files to judge."""
    files = ExportFileStore(root)
    used = await add_export(audit_db, task, files)
    directory = await batch_of(audit_db, root, used)
    age(directory, 25)
    unused = leave_batch(root, task.task_id, 25)
    template = await record(audit_db, used)
    many = [
        template
        | {
            "id": uuid.uuid4(),
            "request_idempotency_key": uuid.uuid4(),
            "artifact_ref": f"{uuid.uuid4().hex}-{uuid.uuid4().hex}",
        }
        for _ in range(1_200)
    ]
    await audit_db.execute(insert(TaskExport), many)
    await audit_db.commit()

    with worker.session() as db:
        found = TaskExportCleanupRepository(db).stored_refs(
            {task.task_id}, {directory.name, unused.name}
        )
    outcome = _clean(worker, root)

    assert found == {template["artifact_ref"]}
    assert (outcome.orphans, outcome.files, outcome.complete) == (1, 0, True)
    assert directory.exists()
    assert not unused.exists()
