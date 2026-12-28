"""A storage that cannot be used is no damaged file (spec 儲存故障不當成檔案損壞; 6.3)."""

import os
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import BinaryIO

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.upload_storage import UploadScope, UploadStorage
from app.modules.task.export_files import ExportFileStore
from app.modules.task.service import get_export_file_store
from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_exports import (
    BODY,
    ExportTask,
    add_export,
    app_files,
    audits,
    export_task,
    fetch,
    record,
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


def _root_gone(root: Path) -> Callable[[], object]:
    moved = root.rename(root.with_name("moved"))
    return lambda: moved.rename(root)


def _root_readable(root: Path) -> Callable[[], object]:
    root.chmod(0o755)
    return lambda: root.chmod(0o700)


def _file_unreadable(root: Path) -> Callable[[], object]:
    [path] = stored(root)
    path.chmod(0)
    return lambda: path.chmod(0o600)


async def _assert_fault(
    db: AsyncSession, browser: Browser, task: ExportTask, export_id: uuid.UUID
) -> None:
    before = await record(db, export_id)
    body = assert_status(await fetch(browser, task, export_id), 500, "INTERNAL_ERROR")
    assert body["message"] == "Something went wrong. Please try again later."
    assert await record(db, export_id) == before
    assert await audits(db) == []


@pytest.mark.parametrize("fault", [_root_gone, _root_readable, _file_unreadable])
async def test_a_storage_that_cannot_be_used_is_a_fault_until_it_is_back(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    fault: Callable[[Path], Callable[[], object]],
) -> None:
    """Scenarios: 儲存的位置不能用, 檔案讀取時出錯 (no permission to read)."""
    export_id = await add_export(audit_db, task, files)
    other = await signed_in(audit_client, "other-one@example.com")

    repair = fault(files.root)
    try:
        await _assert_fault(audit_db, other, task, export_id)
    finally:
        repair()

    response = await fetch(other, task, export_id)
    assert (response.status_code, response.content) == (200, BODY)


class _BrokenDisk(UploadStorage):
    """Opens the files so that the first read fails with the system's ``EBADF``."""

    def open(self, scope: UploadScope, object_key: str) -> BinaryIO:
        with super().open(scope, object_key) as stream:
            size = os.fstat(stream.fileno()).st_size
        descriptor = os.open(self._root / "broken", os.O_WRONLY | os.O_CREAT, 0o600)
        os.ftruncate(descriptor, size)
        return os.fdopen(descriptor, "rb")


async def test_a_read_that_fails_is_a_fault_until_the_disk_is_back(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
) -> None:
    """Scenario: 檔案讀取時出錯 (an I/O error)."""
    export_id = await add_export(audit_db, task, files)
    other = await signed_in(audit_client, "other-one@example.com")

    broken = ExportFileStore(files.root, storage=_BrokenDisk(files.root))
    # nosemgrep: label-suite-test-dependency-overrides -- T4 a disk that fails while it is read
    app.dependency_overrides[get_export_file_store] = lambda: broken
    try:
        await _assert_fault(audit_db, other, task, export_id)
    finally:
        # nosemgrep: label-suite-test-dependency-overrides -- T4 the same, taken back
        app.dependency_overrides.pop(get_export_file_store)

    response = await fetch(other, task, export_id)
    assert (response.status_code, response.content) == (200, BODY)
