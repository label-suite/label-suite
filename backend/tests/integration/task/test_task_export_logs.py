"""What the log says of a refused download, and what it never says (sd §稽核與紀錄檔; 6.6)."""

import io
import re
import uuid
from collections.abc import Callable
from datetime import timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.core.config import Settings
from app.modules.task.export_files import ExportFileStore
from tests.support.browser import Browser
from tests.support.export_queue import queued
from tests.support.export_states import lose_file
from tests.support.task_authz import assert_status
from tests.support.task_exports import (
    EXPORT_KEY,
    NAME,
    ExportTask,
    add_export,
    app_files,
    archive,
    export_task,
    fetch,
    make_safe,
    make_unsafe,
    record,
    signed_in,
)
from tests.support.task_list import set_task_cell

pytestmark = pytest.mark.integration


@pytest.fixture
def files(app: FastAPI) -> ExportFileStore:
    return app_files(app)


@pytest.fixture
async def task(audit_db: AsyncSession, matrix_db: AsyncEngine) -> ExportTask:
    return await export_task(audit_db)


@pytest.fixture
async def other(audit_client: httpx.AsyncClient, task: ExportTask) -> Browser:
    return await signed_in(audit_client, "other-one@example.com")


@pytest.fixture
def logs(
    app: FastAPI, other: Browser, capture_logs: Callable[[Settings], io.StringIO]
) -> Callable[[], list[str]]:
    """Return what was logged since the last time, one entry per record."""
    buffer = capture_logs(app.state.settings)

    def taken() -> list[str]:
        text = buffer.getvalue()
        buffer.seek(0)
        buffer.truncate()
        return [entry for entry in re.split(r"\n(?=timestamp=|\S+=\S+ level=)", text) if entry]

    return taken


def _service(entries: list[str]) -> list[str]:
    return [entry for entry in entries if " refused: " in entry]


def _access(entries: list[str]) -> list[str]:
    return [entry for entry in entries if "request completed" in entry]


async def test_a_refusal_of_the_record_is_one_line_with_a_fixed_code(
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    other: Browser,
    logs: Callable[[], list[str]],
) -> None:
    """Scenario: 被拒絕的下載的紀錄 (404, 409 and the archived task)."""
    expired = await add_export(audit_db, task, files, at=utc_now() - timedelta(days=30))
    for export_id, status, code in (
        (uuid.uuid4(), 404, "NOT_FOUND"),
        (expired, 409, "TASK_EXPORT_EXPIRED"),
    ):
        assert_status(await fetch(other, task, export_id), status, code)
        entries = logs()
        [line] = _service(entries)
        assert "INFO" in line
        assert f"export {export_id} refused: {code}" in line
        assert len(_access(entries)) == 1

    await archive(audit_db, task)
    assert_status(await fetch(other, task, expired), 409, "TASK_EXPORT_REVOKED")
    [line] = _service(logs())
    assert f"export {expired} refused: TASK_EXPORT_REVOKED" in line


async def test_an_identifier_that_is_none_is_not_logged(
    task: ExportTask, other: Browser, logs: Callable[[], list[str]]
) -> None:
    """Scenario: 格式不對的識別碼不進紀錄."""
    assert_status(await fetch(other, task, "CANARY-export"), 404, "NOT_FOUND")

    entries = logs()
    [line] = _service(entries)
    assert "INFO" in line
    assert "export malformed refused: NOT_FOUND" in line
    assert "CANARY-export" not in "\n".join(entries)


async def test_a_damaged_file_is_one_error_and_nothing_else(
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    other: Browser,
    logs: Callable[[], list[str]],
) -> None:
    """Scenario: 被拒絕的下載的紀錄 (a damaged file)."""
    export_id = await add_export(audit_db, task, files)
    row = await record(audit_db, export_id)
    await lose_file(audit_db, task, files, export_id)

    assert_status(await fetch(other, task, export_id), 409, "TASK_EXPORT_DAMAGED")

    [entry] = logs()
    assert "ERROR" in entry
    assert f"export {export_id} refused: TASK_EXPORT_DAMAGED" in entry
    for secret in (row["artifact_ref"], row["artifact_sha256"], NAME, str(files.root)):
        assert secret not in entry
    assert str(task.other) not in entry


async def test_a_storage_fault_is_one_error_with_the_kind_of_the_exception(
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    other: Browser,
    logs: Callable[[], list[str]],
) -> None:
    """Scenario: 被拒絕的下載的紀錄 (the storage)."""
    export_id = await add_export(audit_db, task, files)
    row = await record(audit_db, export_id)
    make_unsafe(files.root)

    assert_status(await fetch(other, task, export_id), 500, "INTERNAL_ERROR")
    make_safe(files.root)

    [entry] = logs()
    assert "ERROR" in entry
    assert "UploadStorageError" in entry
    for secret in (row["artifact_ref"], row["artifact_sha256"], NAME, str(files.root)):
        assert secret not in entry


async def test_who_may_not_download_leaves_an_access_line_only(
    app: FastAPI,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
    other: Browser,
    logs: Callable[[], list[str]],
) -> None:
    """Scenario: 被拒絕的下載的紀錄 (no permission, from the start or while waiting)."""
    export_id = await add_export(audit_db, task, files)
    async with queued(app, lambda: fetch(other, task, export_id)) as waiting:
        await lose_file(audit_db, task, files, export_id)
        await set_task_cell(migrated_engine, "project_leader", EXPORT_KEY, False)
    assert_status(waiting[0].result(), 403, "PERMISSION_DENIED")
    entries = logs()
    assert (len(entries), len(_access(entries))) == (1, 1)

    assert_status(await fetch(other, task, export_id), 403, "PERMISSION_DENIED")
    entries = logs()
    assert (len(entries), len(_access(entries))) == (1, 1)
