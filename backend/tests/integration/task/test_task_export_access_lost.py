"""Losing access while a download waits or is verified (spec 交付前重新檢查; export-files 6.7).

Five downloads run at the same time as the access is lost: one of an export that stays as it is,
and four whose export or file changes meanwhile. Whoever lost access gets the same bytes for all.
"""

import asyncio
import threading
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from contextlib import asynccontextmanager
from functools import partial
from pathlib import Path
from typing import BinaryIO

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditEvent
from app.core.clock import utc_now
from app.core.upload_storage import UploadScope, UploadStorage
from app.modules.account.models import AccountSession
from app.modules.task.export_files import ExportFileStore
from app.modules.task.export_rules import expiry_of
from app.modules.task.models import TaskExport
from app.modules.task.service import get_export_file_store
from tests.support.browser import Browser
from tests.support.export_queue import queued
from tests.support.export_states import EXPIRED_AFTER, lose_file
from tests.support.profile import set_user
from tests.support.task_authz import assert_status
from tests.support.task_exports import (
    BODY,
    EXPORT_KEY,
    ExportTask,
    add_export,
    add_leader,
    app_files,
    archive,
    audits,
    export_task,
    fetch,
    record,
    set_member,
    shape,
    signed_in,
)
from tests.support.task_list import set_task_cell

pytestmark = pytest.mark.integration

type Lose = Callable[[AsyncSession, AsyncEngine, ExportTask], Awaitable[None]]


@pytest.fixture
def files(app: FastAPI) -> ExportFileStore:
    return app_files(app)


@pytest.fixture
async def task(audit_db: AsyncSession, matrix_db: AsyncEngine) -> ExportTask:
    return await export_task(audit_db)


@pytest.fixture
async def other(audit_client: httpx.AsyncClient, task: ExportTask) -> Browser:
    return await signed_in(audit_client, "other-one@example.com")


async def _signed_out(db: AsyncSession, _engine: AsyncEngine, task: ExportTask) -> None:
    await db.execute(
        update(AccountSession)
        .where(AccountSession.user_id == task.other)
        .values(revoked_at=utc_now())
    )
    await db.commit()


async def _account_off(db: AsyncSession, _engine: AsyncEngine, task: ExportTask) -> None:
    await set_user(db, task.other, is_active=False)


async def _disabled(db: AsyncSession, _engine: AsyncEngine, task: ExportTask) -> None:
    await set_member(db, task, task.other, "disabled")


async def _removed(db: AsyncSession, _engine: AsyncEngine, task: ExportTask) -> None:
    await set_member(db, task, task.other, "removed")


async def _permission_off(_db: AsyncSession, engine: AsyncEngine, _task: ExportTask) -> None:
    await set_task_cell(engine, "project_leader", EXPORT_KEY, False)


LOSSES = [
    (_signed_out, 401, "AUTH_REQUIRED"),
    (_account_off, 401, "AUTH_REQUIRED"),
    (_disabled, 404, "NOT_FOUND"),
    (_removed, 404, "NOT_FOUND"),
    (_permission_off, 403, "PERMISSION_DENIED"),
]


async def _exports(
    db: AsyncSession, task: ExportTask, files: ExportFileStore
) -> tuple[list[uuid.UUID], Callable[[], Awaitable[None]]]:
    """Write five ready exports, and return what spoils the last four of them."""
    former = await add_leader(db, task.task_id, "former@example.com")
    healthy, gone, altered, expired = [await add_export(db, task, files) for _ in range(4)]
    revoked = await add_export(db, task, files, requested_by=former)

    async def spoil() -> None:
        await lose_file(db, task, files, gone)
        _alter(files.root, (await record(db, altered))["artifact_ref"])
        old = utc_now() - EXPIRED_AFTER
        await db.execute(
            update(TaskExport)
            .where(TaskExport.id == expired)
            .values(exported_at=old, expires_at=expiry_of(old))
        )
        await set_member(db, task, former, "removed")

    return [healthy, gone, altered, expired, revoked], spoil


def _alter(root: Path, ref: str) -> None:
    [path] = [each for each in root.rglob(ref.partition("-")[2]) if each.is_file()]
    path.write_bytes(BODY[:-1] + b"!")


@pytest.mark.parametrize(("lose", "status", "code"), LOSSES)
async def test_who_loses_access_while_waiting_is_told_that_only(
    app: FastAPI,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
    other: Browser,
    lose: Lose,
    status: int,
    code: str,
) -> None:
    """Scenarios: 排隊或核對時失去權限 (waiting), 失去權限的人不知道檔案的狀況."""
    exports, spoil = await _exports(audit_db, task, files)

    downloads = [partial(fetch, other, task, export_id) for export_id in exports]
    async with queued(app, *downloads) as running:
        await spoil()
        await lose(audit_db, migrated_engine, task)

    _assert_one_refusal([each.result() for each in running], status, code)
    assert await audits(audit_db) == []


def _assert_one_refusal(answers: list[httpx.Response], status: int, code: str) -> None:
    for answer in answers:
        assert_status(answer, status, code)
        assert BODY[:10] not in answer.content
    assert len({shape(answer) for answer in answers}) == 1


class _SlowDisk(UploadStorage):
    """Opens a file and then stops until the test lets it go on."""

    def __init__(self, root: Path) -> None:
        super().__init__(root)
        self.opened = threading.Semaphore(0)
        self.go_on = threading.Event()

    def open(self, scope: UploadScope, object_key: str) -> BinaryIO:
        stream = super().open(scope, object_key)
        self.opened.release()
        assert self.go_on.wait(30)
        return stream


@pytest.fixture
def slow_disk(app: FastAPI, files: ExportFileStore) -> Iterator[_SlowDisk]:
    disk = _SlowDisk(files.root)
    slow = ExportFileStore(files.root, storage=disk)
    # nosemgrep: label-suite-test-dependency-overrides -- T4 a disk that stops while it is read
    app.dependency_overrides[get_export_file_store] = lambda: slow
    yield disk
    disk.go_on.set()
    # nosemgrep: label-suite-test-dependency-overrides -- T4 the same, taken back
    app.dependency_overrides.pop(get_export_file_store)


@asynccontextmanager
async def _verifying(
    disk: _SlowDisk, *downloads: Callable[[], Awaitable[httpx.Response]]
) -> AsyncIterator[list[asyncio.Future[httpx.Response]]]:
    """Let the downloads stop with their files open while the body runs."""
    running = [asyncio.ensure_future(download()) for download in downloads]
    for _ in running:
        assert await asyncio.to_thread(disk.opened.acquire, True, 30)
    yield running
    assert not any(each.done() for each in running)
    disk.go_on.set()
    await asyncio.wait_for(asyncio.gather(*running), 30)


@pytest.mark.parametrize(("lose", "status", "code"), LOSSES)
async def test_who_loses_access_while_the_file_is_verified_is_told_that_only(
    app: FastAPI,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
    other: Browser,
    slow_disk: _SlowDisk,
    lose: Lose,
    status: int,
    code: str,
) -> None:
    """Scenarios: 排隊或核對時失去權限 (verifying), 失去權限的人不知道檔案的狀況."""
    exports, spoil = await _exports(audit_db, task, files)
    app.state.export_verification_limiter.total_tokens = len(exports)

    downloads = [partial(fetch, other, task, export_id) for export_id in exports]
    async with _verifying(slow_disk, *downloads) as running:
        await spoil()
        await lose(audit_db, migrated_engine, task)

    _assert_one_refusal([each.result() for each in running], status, code)
    assert await audits(audit_db) == []


@pytest.mark.parametrize(
    ("also_lost", "status", "code"),
    [
        (None, 409, "TASK_EXPORT_REVOKED"),
        (_permission_off, 403, "PERMISSION_DENIED"),
        (_removed, 404, "NOT_FOUND"),
    ],
)
async def test_a_task_archived_while_a_download_waits(
    app: FastAPI,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
    other: Browser,
    also_lost: Lose | None,
    status: int,
    code: str,
) -> None:
    """Scenario: 排隊時任務被封存."""
    healthy, gone = [await add_export(audit_db, task, files) for _ in range(2)]

    downloads = [partial(fetch, other, task, export_id) for export_id in (healthy, gone)]
    async with queued(app, *downloads) as running:
        await lose_file(audit_db, task, files, gone)
        await archive(audit_db, task)
        if also_lost is not None:
            await also_lost(audit_db, migrated_engine, task)

    _assert_one_refusal([each.result() for each in running], status, code)
    assert await audits(audit_db) == []


async def test_the_record_names_the_role_of_the_last_check(
    app: FastAPI,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    other: Browser,
) -> None:
    """Scenario: 稽核用重新檢查後的身分."""
    export_id = await add_export(audit_db, task, files)

    async with queued(app, partial(fetch, other, task, export_id)) as running:
        await set_user(audit_db, task.other, role="super_admin")

    assert (running[0].result().status_code, running[0].result().content) == (200, BODY)
    roles = await audit_db.scalars(
        select(AuditEvent.actor_role).where(AuditEvent.action == "task_export.downloaded")
    )
    assert list(roles) == ["super_admin"]
