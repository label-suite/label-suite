"""One audit record for each download that was let through, none for a refusal (6.3; S9)."""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditActor
from app.core.clock import utc_now
from app.modules.task.export_files import ExportFileStore
from app.modules.task.service import TaskExportService
from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_exports import (
    BODY,
    ExportTask,
    add_export,
    add_leader,
    app_files,
    audits,
    content_of,
    export_path,
    export_task,
    fetch,
    grant_of,
    make_safe,
    make_unsafe,
    record,
    request_of,
    signed_in,
    stored,
)

pytestmark = pytest.mark.integration


@pytest.fixture
def files(app: FastAPI) -> ExportFileStore:
    return app_files(app)


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    return await export_task(audit_db)


async def test_exporting_downloading_and_stopping_leave_one_record_each(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    """Scenario: 三種動作的稽核."""
    service = TaskExportService(audit_db, files)
    ticket = await service.begin(grant_of(task), request_of(task))
    await service.store(ticket.export_id, content_of(), task.actor)
    other = await signed_in(audit_client, "other-one@example.com")
    for _ in range(2):
        assert (await fetch(other, task, ticket.export_id)).status_code == 200
    await service.stop_source_deleted(task.task_id, ticket.export_id, AuditActor.system())

    details = {"format": "json", "row_count": 1}
    assert await audits(audit_db) == [
        ("task_export.created", task.leader, details),
        ("task_export.downloaded", task.other, details),
        ("task_export.downloaded", task.other, details),
        ("task_export.source_deleted", None, details),
    ]


async def test_a_refused_download_leaves_no_record(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    """Scenario: 被拒絕的下載沒有稽核."""
    db = audit_db
    await add_leader(db, task.task_id, "reviewer@example.com", role="reviewer")
    ready = await add_export(db, task, files)
    refused = {
        await add_export(db, task): "TASK_EXPORT_NOT_READY",
        await add_export(db, task, failure_code="too_large"): "TASK_EXPORT_TOO_LARGE",
        await add_export(db, task, failure_code="store_failed"): "TASK_EXPORT_FAILED",
        await add_export(db, task, files, source_deleted=True): "TASK_EXPORT_SOURCE_DELETED",
        await add_export(db, task, files, at=utc_now() - timedelta(days=30)): (
            "TASK_EXPORT_EXPIRED"
        ),
    }
    other = await signed_in(audit_client, "other-one@example.com")
    reviewer = await signed_in(audit_client, "reviewer@example.com")

    assert_status(await fetch(Browser(audit_client), task, ready), 401, "AUTH_REQUIRED")
    assert_status(await fetch(reviewer, task, ready), 403, "PERMISSION_DENIED")
    assert_status(await fetch(other, task, uuid.uuid4()), 404, "NOT_FOUND")
    for export_id, code in refused.items():
        assert_status(await fetch(other, task, export_id), 409, code)
    make_unsafe(files.root)
    assert_status(await fetch(other, task, ready), 500, "INTERNAL_ERROR")
    make_safe(files.root)
    for path in stored(files.root):
        path.unlink()
    assert_status(await fetch(other, task, ready), 409, "TASK_EXPORT_DAMAGED")

    assert await audits(db) == []


@asynccontextmanager
async def _no_audit_records(engine: AsyncEngine) -> AsyncIterator[None]:
    """Let the database itself refuse every new audit record."""
    if engine.dialect.name == "sqlite":
        create = [
            "CREATE TRIGGER refuse_audit BEFORE INSERT ON audit_events"
            " BEGIN SELECT RAISE(ABORT, 'refused'); END"
        ]
        drop = ["DROP TRIGGER refuse_audit"]
    else:
        create = [
            "CREATE FUNCTION refuse_audit() RETURNS trigger LANGUAGE plpgsql"
            " AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$",
            "CREATE TRIGGER refuse_audit BEFORE INSERT ON audit_events"
            " FOR EACH ROW EXECUTE FUNCTION refuse_audit()",
        ]
        drop = ["DROP TRIGGER refuse_audit ON audit_events", "DROP FUNCTION refuse_audit()"]
    async with engine.begin() as conn:
        for statement in create:
            await conn.execute(text(statement))
    try:
        yield
    finally:
        async with engine.begin() as conn:
            for statement in drop:
                await conn.execute(text(statement))


async def test_a_download_that_cannot_be_recorded_delivers_nothing(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    export_id = await add_export(audit_db, task, files)
    before = await record(audit_db, export_id)
    other = await signed_in(audit_client, "other-one@example.com")

    async with _no_audit_records(migrated_engine):
        response = await other.request("GET", export_path(task.task_id, export_id))
        assert_status(response, 500, "INTERNAL_ERROR")

    assert BODY not in response.content
    assert await record(audit_db, export_id) == before
    assert (await fetch(other, task, export_id)).content == BODY
    assert len(await audits(audit_db)) == 1
