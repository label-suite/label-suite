"""Keeping an export depends on neither its output type nor its format (8.2; Hard Rule 5)."""

from datetime import timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import create_celery_app
from app.core.clock import utc_now
from app.modules.task.export_rules import EXPORT_FORMATS, expiry_of
from app.modules.task.models import TaskExport
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.service import TaskExportService
from app.modules.task.tasks import CLEAN_UP_TASK_EXPORTS_TASK
from tests.support.task_authz import assert_status
from tests.support.task_exports import (
    ExportTask,
    app_files,
    audits,
    content_of,
    export_task,
    fetch,
    grant_of,
    record,
    request_of,
    signed_in,
    stored,
)

pytestmark = pytest.mark.integration

MADE_UP = "made_up_melody"
"""An output type the platform does not have."""

CONTENT = b"\x00\xff no JSON at all {]"


async def _whole_life(
    app: FastAPI, client: httpx.AsyncClient, db: AsyncSession, task: ExportTask, layout: str
) -> list[object]:
    """Begin, store, download, expire and clean up one export; return what each step gave."""
    files = app_files(app)
    service = TaskExportService(db, files)
    request = request_of(
        task,
        export_format=layout,
        conditions_snapshot={"outputs": [MADE_UP], "settings": {MADE_UP: {"pitch": 1.0}}},
    )
    ticket = await service.begin(grant_of(task), request)
    result = await service.store(ticket.export_id, content_of(CONTENT), task.actor)
    browser = await signed_in(client, "other-one@example.com")
    delivered = await fetch(browser, task, ticket.export_id)
    old = utc_now() - timedelta(days=30)
    await db.execute(
        update(TaskExport)
        .where(TaskExport.id == ticket.export_id)
        .values(exported_at=old, expires_at=expiry_of(old))
    )
    await db.commit()
    expired = await fetch(browser, task, ticket.export_id)
    assert_status(expired, 409, "TASK_EXPORT_EXPIRED")
    worker = create_celery_app(app.state.settings)
    cleaned = worker.tasks[CLEAN_UP_TASK_EXPORTS_TASK].apply().successful()
    row = await record(db, ticket.export_id)
    return [
        (ticket.created, ticket.state, result.state, result.failure_code),
        (delivered.status_code, delivered.content, delivered.headers["Content-Type"]),
        (cleaned, row["status"], row["artifact_ref"], stored(files.root)),
    ]


async def test_an_export_of_a_made_up_output_type_goes_the_whole_way(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 虛構的輸出類型走完全程."""
    assert MADE_UP not in str(OUTPUT_TYPE_CATALOG)
    task = await export_task(audit_db)

    lives = [
        await _whole_life(app, audit_client, audit_db, task, layout) for layout in EXPORT_FORMATS
    ]

    assert len(lives) == 2
    assert lives[0] == lives[1]
    assert lives[0] == [
        (True, "processing", "ready", None),
        (200, CONTENT, "application/octet-stream"),
        (True, "ready", None, []),
    ]
    assert [entry[0] for entry in await audits(audit_db)] == [
        "task_export.created",
        "task_export.downloaded",
    ] * 2
