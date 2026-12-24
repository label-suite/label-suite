"""Ending the downloads of an export because its source was deleted (export-files 5.6)."""

import uuid
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditActor
from app.modules.task.export_files import ExportFileStore
from app.modules.task.service import TaskExportService
from tests.support.failing_writes import writes_of
from tests.support.task_exports import (
    ExportTask,
    add_export,
    audits,
    content_of,
    export_task,
    private_root,
    record,
    session_of,
)

pytestmark = pytest.mark.integration

SYSTEM = AuditActor.system()


@pytest.fixture
def files(tmp_path: Path) -> ExportFileStore:
    return ExportFileStore(private_root(tmp_path))


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    return await export_task(audit_db)


async def test_stopping_again_does_not_change_the_first_time(
    audit_db: AsyncSession, task: ExportTask, files: ExportFileStore
) -> None:
    """Scenario: 重複停止不改變第一次."""
    elsewhere = await export_task(audit_db, "two")
    export_id = await add_export(audit_db, task, files)
    foreign = await add_export(audit_db, elsewhere, files)
    before = await record(audit_db, export_id), await record(audit_db, foreign)
    service = TaskExportService(audit_db, files)

    assert await service.stop_source_deleted(task.task_id, export_id, SYSTEM) is True
    first = await record(audit_db, export_id)
    assert await service.stop_source_deleted(task.task_id, export_id, task.actor) is False
    assert await service.stop_source_deleted(task.task_id, foreign, SYSTEM) is False
    assert await service.stop_source_deleted(task.task_id, uuid.uuid4(), SYSTEM) is False

    assert first["source_deleted_at"] is not None
    assert first == before[0] | {"source_deleted_at": first["source_deleted_at"]}
    assert await record(audit_db, export_id) == first
    assert await record(audit_db, foreign) == before[1]
    assert await audits(audit_db) == [
        ("task_export.source_deleted", None, {"format": "json", "row_count": 1})
    ]


async def test_an_export_stopped_while_processing_is_stored_all_the_same(
    audit_db: AsyncSession, task: ExportTask, files: ExportFileStore
) -> None:
    """Scenarios: 處理中就停止, 還沒做好就停止的稽核."""
    export_id = await add_export(audit_db, task)
    service = TaskExportService(audit_db, files)

    assert await service.stop_source_deleted(task.task_id, export_id, task.actor) is True
    result = await service.store(export_id, content_of(), task.actor)

    assert result.state == "ready"
    row = await record(audit_db, export_id)
    assert (row["status"], row["source_deleted_at"] is None) == ("ready", False)
    assert await audits(audit_db) == [
        ("task_export.source_deleted", task.leader, {"format": "json", "row_count": None}),
        ("task_export.created", task.leader, {"format": "json", "row_count": 1}),
    ]


async def test_a_stop_without_its_audit_record_does_not_happen(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, task: ExportTask, files: ExportFileStore
) -> None:
    """Scenario: 匯出成功或停止下載的稽核失敗 (the stop)."""
    export_id = await add_export(audit_db, task, files)
    before = await record(audit_db, export_id)

    async with session_of(migrated_engine) as db:
        with (
            writes_of(migrated_engine.sync_engine, fail_at=2) as writes,
            pytest.raises(RuntimeError),
        ):
            await TaskExportService(db, files).stop_source_deleted(task.task_id, export_id, SYSTEM)

    assert writes == ["task_export", "audit_events"]
    assert await record(audit_db, export_id) == before
    assert await audits(audit_db) == []
