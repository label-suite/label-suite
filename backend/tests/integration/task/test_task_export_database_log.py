"""What a failing write of the worker leaves in PostgreSQL's own log (8.1; clarification Q3, Q4).

The worker's driver writes the values into the statement, and PostgreSQL logs a statement that
fails. This file only makes the failures happen, with fixed strings, and checks what can be
checked from here. The log itself is looked at by hand: ``tasks.md`` 8.1 says how to run this file
against a server started like the production tier's and what must not be in its log.
"""

import io
import logging
import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path

import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, text, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import Session

from app.core.audit import AuditActor
from app.core.config import Settings
from app.core.worker_db import WorkerDatabase
from app.modules.account.models import User
from app.modules.task.export_files import ExportFileStore
from app.modules.task.models import TaskExport
from app.modules.task.service import (
    TaskExportService,
    TaskExportStoreError,
    TaskExportWorkerService,
)
from tests.conftest import make_test_database_settings
from tests.factories.tasks import add_membership, add_task
from tests.support.annotation_work import add_run
from tests.support.failing_writes import no_audit_records
from tests.support.task_exports import (
    ExportTask,
    audits,
    content_of,
    grant_of,
    private_root,
    record,
    request_of,
    stored,
)

pytestmark = pytest.mark.integration

FIRST = uuid.UUID("aaaaaaaa-0769-4000-8000-00000000000a")
"""Whose exports fail while they are made ready: this account must not be in the server's log."""

SECOND = uuid.UUID("bbbbbbbb-0769-4000-8000-00000000000b")
"""Whose export fails while its audit record is written: this one may be (Q4)."""

CONTENT = b'{"rows": ["CANARY-769-content"]}'


@dataclass(frozen=True)
class _Scene:
    first: ExportTask
    second: ExportTask


async def _account(db: AsyncSession, user_id: uuid.UUID, name: str) -> None:
    db.add(
        User(
            id=user_id,
            email=f"canary-769-{name}@example.com",
            name=f"CANARY-769-name-{name}",
            role="user",
            is_active=True,
        )
    )
    await db.commit()


@pytest.fixture
async def scene(audit_db: AsyncSession) -> _Scene:
    if audit_db.get_bind().dialect.name != "postgresql":
        pytest.skip("SQLite keeps no log of its statements")
    await _account(audit_db, FIRST, "first")
    await _account(audit_db, SECOND, "second")
    task = await add_task(audit_db, created_by=FIRST, status="dry_run_in_progress")
    for leader in (FIRST, SECOND):
        await add_membership(audit_db, task_id=task.id, user_id=leader, task_role="project_leader")
    run = await add_run(audit_db, task.id)
    return _Scene(
        ExportTask(task.id, FIRST, SECOND, run.run_id, run.cycle_id),
        ExportTask(task.id, SECOND, FIRST, run.run_id, run.cycle_id),
    )


@pytest.fixture
async def worker(scene: _Scene, tmp_path: Path) -> AsyncIterator[WorkerDatabase]:
    database = WorkerDatabase(make_test_database_settings(tmp_path))
    yield database
    database.dispose()


@pytest.fixture
def logged(
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> Callable[[], str]:
    buffer = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    caplog.set_level(logging.DEBUG)
    return lambda: (
        buffer.getvalue()
        + "\n".join(f"{each.getMessage()} {each.__dict__}" for each in caplog.records)
    )


async def _begun(db: AsyncSession, task: ExportTask, files: ExportFileStore) -> uuid.UUID:
    request = request_of(task, conditions_snapshot={"note": "CANARY-769-conditions"})
    return (await TaskExportService(db, files).begin(grant_of(task), request)).export_id


def _store(db: Session, files: ExportFileStore, export_id: uuid.UUID, leader: uuid.UUID) -> None:
    with pytest.raises(TaskExportStoreError):
        TaskExportWorkerService(db, files).store(
            export_id, content_of(CONTENT), AuditActor.user(leader, "user")
        )


def _store_while_locked(
    worker: WorkerDatabase, tmp_path: Path, files: ExportFileStore, export_id: uuid.UUID
) -> list[str]:
    """Store while another connection holds the record, until the worker's change times out."""
    failed: list[str] = []
    holding = WorkerDatabase(make_test_database_settings(tmp_path))
    with holding.session() as holder, worker.session() as db:
        holder.execute(
            update(TaskExport).where(TaskExport.id == export_id).values(status=TaskExport.status)
        )

        def let_go(context: object) -> None:
            failed.append(str(getattr(context, "statement", "")))
            holder.rollback()

        db.execute(text("SET lock_timeout = '300ms'"))
        db.commit()
        event.listen(Engine, "handle_error", let_go)
        try:
            _store(db, files, export_id, FIRST)
        finally:
            event.remove(Engine, "handle_error", let_go)
        db.execute(text("RESET lock_timeout"))
        db.commit()
    holding.dispose()
    return failed


@asynccontextmanager
async def _nothing_gets_ready(engine: AsyncEngine) -> AsyncIterator[None]:
    """Let a CHECK of the test refuse every export that is made ready."""
    async with engine.begin() as conn:
        await conn.execute(
            text("ALTER TABLE task_export ADD CONSTRAINT refuse_ready CHECK (status <> 'ready')")
        )
    try:
        yield
    finally:
        async with engine.begin() as conn:
            await conn.execute(text("ALTER TABLE task_export DROP CONSTRAINT refuse_ready"))


async def test_every_failing_write_of_the_worker_ends_as_a_failed_export(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    scene: _Scene,
    worker: WorkerDatabase,
    logged: Callable[[], str],
    tmp_path: Path,
) -> None:
    """Scenarios: 背景工作收尾出錯時資料庫的紀錄, 背景工作寫稽核出錯時資料庫的紀錄."""
    root = private_root(tmp_path)
    files = ExportFileStore(root)
    locked, refused = [await _begun(audit_db, scene.first, files) for _ in range(2)]
    unrecorded = await _begun(audit_db, scene.second, files)

    failed = _store_while_locked(worker, tmp_path, files, locked)
    async with _nothing_gets_ready(migrated_engine):
        with worker.session() as db:
            _store(db, files, refused, FIRST)
    async with no_audit_records(migrated_engine):
        with worker.session() as db:
            _store(db, files, unrecorded, SECOND)

    assert [statement.split()[:2] for statement in failed] == [["UPDATE", "task_export"]]
    rows = [await record(audit_db, each) for each in (locked, refused, unrecorded)]
    assert {(row["status"], row["failure_code"]) for row in rows} == {("failed", "store_failed")}
    assert stored(root) == []
    assert await audits(audit_db) == []
    for secret in ("CANARY-769", "canary-769", str(FIRST), FIRST.hex, str(SECOND), SECOND.hex):
        assert secret not in logged()
