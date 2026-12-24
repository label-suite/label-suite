"""Two actions on one export at the same time (export-files 5.7; system-design §怎麼測).

On PostgreSQL the first stops inside its transaction until the second stands at its lock. SQLite
has one writer at a time, so there the two run one after the other.
"""

import uuid
from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.modules.task.export_files import ExportFileStore
from app.modules.task.export_rules import ExportResult
from app.modules.task.models import TaskExportRun
from app.modules.task.repository import TaskExportRepository
from app.modules.task.service import TaskExportService
from tests.support.overlap import in_order
from tests.support.task_exports import (
    BODY,
    ExportTask,
    add_export,
    audits,
    content_of,
    export_task,
    exports,
    grant_of,
    private_root,
    record,
    request_of,
    session_of,
    stored,
)

pytestmark = pytest.mark.integration


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return private_root(tmp_path)


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    return await export_task(audit_db)


async def test_two_equal_beginnings_make_one_export(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, task: ExportTask, root: Path
) -> None:
    """Scenario: 兩個相同的開始同時到."""
    request = request_of(task)
    async with session_of(migrated_engine) as one, session_of(migrated_engine) as two:
        first, second = await in_order(
            migrated_engine,
            TaskExportService(one, ExportFileStore(root)).begin(grant_of(task), request),
            TaskExportService(two, ExportFileStore(root)).begin(grant_of(task), request),
            stop_before="INSERT INTO task_export_run",
        )

    assert (first.created, second.created) == (True, False)
    assert first.export_id == second.export_id
    assert (first.state, second.state) == ("processing", "processing")
    assert await exports(audit_db) == [first.export_id]
    assert await audit_db.scalar(select(func.count()).select_from(TaskExportRun)) == 1


async def test_two_who_store_the_same_export_leave_one_file(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, task: ExportTask, root: Path
) -> None:
    """Scenario: 兩邊同時替同一筆存檔."""
    export_id = await add_export(audit_db, task)
    files = ExportFileStore(root)
    async with session_of(migrated_engine) as one, session_of(migrated_engine) as two:
        first, second = await in_order(
            migrated_engine,
            TaskExportService(one, files).store(export_id, content_of(), task.actor),
            TaskExportService(two, files).store(export_id, content_of(b"other"), task.actor),
            stop_before="INSERT INTO audit_events",
        )

    assert first == second == ExportResult(export_id, "ready", None, is_revoked=False)
    assert [file.read_bytes() for file in stored(root)] == [BODY]
    assert len(await audits(audit_db)) == 1


async def _overdue(engine: AsyncEngine, export_id: uuid.UUID) -> bool:
    """Fail the export as the clean-up does once its hour is over, and stop before the commit."""
    later = utc_now() + timedelta(hours=1)
    async with session_of(engine) as db:
        failed = await db.run_sync(
            lambda session: TaskExportRepository(session).fail_overdue(export_id, later)
        )
        await db.scalar(select(func.count()).select_from(TaskExportRun))
        await db.commit()
    return failed


@pytest.mark.parametrize("storing_first", [True, False])
async def test_storing_and_the_end_of_the_hour_exclude_each_other(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    root: Path,
    storing_first: bool,
) -> None:
    """Scenario: 存檔收尾和逾時清理同時發生."""
    export_id = await add_export(audit_db, task)
    end = ExportResult(export_id, "failed", "overdue", is_revoked=False)
    async with session_of(migrated_engine) as db:
        store = TaskExportService(db, ExportFileStore(root)).store(
            export_id, content_of(), task.actor
        )
        if storing_first:
            result, cleaned = await in_order(
                migrated_engine,
                store,
                _overdue(migrated_engine, export_id),
                stop_before="INSERT INTO audit_events",
            )
        else:
            cleaned, result = await in_order(
                migrated_engine,
                _overdue(migrated_engine, export_id),
                store,
                stop_before="SELECT count(*)",
            )

    row = await record(audit_db, export_id)
    if storing_first:
        assert (cleaned, result.state, row["status"]) == (False, "ready", "ready")
        assert [file.read_bytes() for file in stored(root)] == [BODY]
        assert len(await audits(audit_db)) == 1
    else:
        assert (cleaned, result) == (True, end)
        assert (row["status"], row["failure_code"]) == ("failed", "overdue")
        assert stored(root) == []
        assert await audits(audit_db) == []
