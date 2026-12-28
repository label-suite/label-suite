"""A download at the same time as an archiving or a deleted source (export-files 6.7; D6)."""

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditActor
from app.core.clock import utc_now
from app.modules.task.export_files import ExportFileStore
from app.modules.task.service import TaskExportService
from tests.support.overlap import in_order
from tests.support.pause import read_during
from tests.support.task_authz import assert_status
from tests.support.task_exports import (
    BODY,
    ExportTask,
    add_export,
    app_files,
    archive,
    audits,
    export_task,
    fetch,
    record,
    session_of,
    signed_in,
)
from tests.support.task_lock import held_task, touch

pytestmark = pytest.mark.integration

LOCK = "UPDATE task_export SET"
"""The first statement after the file was verified."""


@pytest.fixture
def files(app: FastAPI) -> ExportFileStore:
    return app_files(app)


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    return await export_task(audit_db)


async def test_a_task_archived_while_the_file_is_verified_ends_the_download(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    """Scenario: 下載和封存同時發生 (1)."""
    export_id = await add_export(audit_db, task, files)
    other = await signed_in(audit_client, "other-one@example.com")

    response = await read_during(
        app.state.engine.sync_engine,
        LOCK,
        fetch(other, task, export_id),
        lambda: archive(audit_db, task),
    )

    assert_status(response, 409, "TASK_EXPORT_REVOKED")
    assert BODY not in response.content
    assert await audits(audit_db) == []


async def test_a_download_does_not_wait_for_an_archiving_that_is_not_committed(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    """Scenario: 下載和封存同時發生 (2). SQLite has one writer, so there it comes first."""
    export_id = await add_export(audit_db, task, files)
    other = await signed_in(audit_client, "other-one@example.com")
    archiving = touch(task.task_id, archived_at=utc_now(), archived_by_user_id=task.leader)

    if migrated_engine.dialect.name == "sqlite":
        response = await fetch(other, task, export_id)
        async with held_task(migrated_engine, archiving):
            pass
    else:
        async with held_task(migrated_engine, archiving):
            response = await fetch(other, task, export_id)

    assert (response.status_code, response.content) == (200, BODY)
    assert [entry[:2] for entry in await audits(audit_db)] == [
        ("task_export.downloaded", task.other)
    ]
    assert_status(await fetch(other, task, export_id), 409, "TASK_EXPORT_REVOKED")


@pytest.mark.parametrize("stop_first", [True, False])
async def test_a_deleted_source_and_a_download_come_one_after_the_other(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
    stop_first: bool,
) -> None:
    """Scenario: 下載和來源已刪除同時發生."""
    export_id = await add_export(audit_db, task, files)
    other = await signed_in(audit_client, "other-one@example.com")
    async with session_of(migrated_engine) as db:
        stopping = TaskExportService(db, files).stop_source_deleted(
            task.task_id, export_id, AuditActor.system()
        )
        download = fetch(other, task, export_id)
        before_audit = "INSERT INTO audit_events"
        if stop_first:
            stopped, response = await in_order(
                migrated_engine, stopping, download, stop_before=before_audit
            )
        else:
            response, stopped = await in_order(
                app.state.engine, download, stopping, stop_before=before_audit
            )

    assert stopped is True
    assert (await record(audit_db, export_id))["source_deleted_at"] is not None
    actions = [entry[0] for entry in await audits(audit_db)]
    if stop_first:
        assert_status(response, 409, "TASK_EXPORT_SOURCE_DELETED")
        assert actions == ["task_export.source_deleted"]
    else:
        assert (response.status_code, response.content) == (200, BODY)
        assert actions == ["task_export.downloaded", "task_export.source_deleted"]
