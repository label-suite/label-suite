"""Opening an export for a download: every check, at a fixed time (export-files 6.2; D6, D7)."""

import uuid
from collections.abc import Awaitable, Callable, Iterator
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, BinaryIO

import pytest
from anyio import CapacityLimiter
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditActor
from app.core.authz import AccessGrant, PermissionDeniedError
from app.core.clock import Clock, utc_now
from app.core.errors import AppError, NotFoundError
from app.core.upload_storage import UploadStorageError
from app.modules.task.errors import (
    TaskExportDamagedError,
    TaskExportExpiredError,
    TaskExportFailedError,
    TaskExportNotReadyError,
    TaskExportRevokedError,
    TaskExportSourceDeletedError,
    TaskExportTooLargeError,
)
from app.modules.task.export_files import ExportFileStore
from app.modules.task.service import (
    ExportDownload,
    TaskExportDownloadService,
    TaskExportService,
)
from tests.support.task_exports import (
    BODY,
    NAME,
    ExportTask,
    add_export,
    audits,
    export_task,
    grant_of,
    make_safe,
    make_unsafe,
    private_root,
    record,
    session_of,
    set_member,
    stored,
)

pytestmark = pytest.mark.integration

type Change = Callable[[], Awaitable[object]]


class Files(ExportFileStore):
    """The real store; it remembers what it opened."""

    def __init__(self, root: Path) -> None:
        super().__init__(root)
        self.opened: list[BinaryIO] = []
        self.asked = 0

    def open_verified(self, task_id: uuid.UUID, ref: str, sha256: str, size: int) -> BinaryIO:
        self.asked += 1
        stream = super().open_verified(task_id, ref, sha256, size)
        self.opened.append(stream)
        return stream


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return private_root(tmp_path)


@pytest.fixture
def files(root: Path) -> Iterator[Files]:
    store = Files(root)
    yield store
    for stream in store.opened:
        stream.close()


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    return await export_task(audit_db)


async def _yes() -> bool:
    return True


class Download:
    """Downloads as the other leader, with what may happen on the way."""

    def __init__(self, engine: AsyncEngine, task: ExportTask, files: ExportFileStore) -> None:
        self._engine, self._files = engine, files
        self.grant = grant_of(task, user_id=task.other)
        self.limiter = CapacityLimiter(2)
        self.meanwhile: Change | None = None
        self.authorized: list[AccessGrant] = []
        self.refusal: Exception | None = None

    async def __call__(
        self, export_id: uuid.UUID | str, *, clock: Clock = utc_now
    ) -> ExportDownload | None:
        """Open the export; ``meanwhile`` happens after the first checks, before the file."""

        async def still_wanted() -> bool:
            if self.meanwhile is not None:
                await self.meanwhile()
            return True

        async def authorize_again() -> AccessGrant:
            self.authorized.append(self.grant)
            if self.refusal is not None:
                raise self.refusal
            return self.grant

        async with session_of(self._engine) as db:
            return await TaskExportDownloadService(db, self._files, self.limiter, clock=clock).open(
                self.grant, str(export_id), still_wanted, authorize_again
            )


@pytest.fixture
def download(migrated_engine: AsyncEngine, task: ExportTask, files: Files) -> Download:
    return Download(migrated_engine, task, files)


async def _answer(
    download: Download, export_id: uuid.UUID | str, moment: datetime
) -> type[AppError] | bytes:
    """Return the bytes of the export at ``moment``, or the kind of refusal."""
    try:
        found = await download(export_id, clock=lambda: moment)
    except AppError as refused:
        return type(refused)
    assert found is not None
    with found.stream as stream:
        return stream.read()


async def test_a_ready_export_is_opened_and_recorded(
    audit_db: AsyncSession, task: ExportTask, files: Files, download: Download
) -> None:
    export_id = await add_export(audit_db, task, files)
    before = await record(audit_db, export_id)

    found = await download(export_id)

    assert found is not None
    assert (found.file_name, found.byte_size) == (NAME, len(BODY))
    assert found.stream.read() == BODY
    assert NAME not in repr(found)
    assert await record(audit_db, export_id) == before
    assert await audits(audit_db) == [
        ("task_export.downloaded", task.other, {"format": "json", "row_count": 1})
    ]


async def test_the_person_authorised_last_is_the_one_recorded(
    audit_db: AsyncSession, task: ExportTask, files: Files, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 稽核用重新檢查後的身分 (the service)."""
    export_id = await add_export(audit_db, task, files)
    first = grant_of(task, user_id=task.other)

    async def again() -> AccessGrant:
        return replace(first, principal=replace(first.principal, user_id=task.leader))

    async with session_of(migrated_engine) as db:
        service = TaskExportDownloadService(db, files, CapacityLimiter(2))
        assert await service.open(first, str(export_id), _yes, again) is not None

    assert [entry[1] for entry in await audits(audit_db)] == [task.leader]


def _at(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=UTC)


@pytest.mark.parametrize(
    ("made", "answers"),
    [
        (
            "2027-01-01T08:00:00",
            [
                ("2027-01-31T07:59:59", BODY),
                ("2027-01-31T08:00:00", TaskExportExpiredError),
                ("2028-01-01T07:59:59", TaskExportExpiredError),
                ("2028-01-01T08:00:00", NotFoundError),
            ],
        ),
        (
            "2028-02-29T10:00:00",
            [
                ("2029-02-28T23:59:59", TaskExportExpiredError),
                ("2029-03-01T00:00:00", NotFoundError),
            ],
        ),
        (
            "2027-02-28T10:00:00",
            [
                ("2028-02-28T09:59:59", TaskExportExpiredError),
                ("2028-02-28T10:00:00", NotFoundError),
                ("2028-02-29T00:00:00", NotFoundError),
                ("2028-02-29T09:59:59", NotFoundError),
                ("2028-02-29T10:00:00", NotFoundError),
            ],
        ),
        (
            "2027-03-01T00:00:00",
            [
                ("2028-02-29T23:59:59", TaskExportExpiredError),
                ("2028-03-01T00:00:00", NotFoundError),
            ],
        ),
    ],
)
async def test_the_limits_of_a_ready_export(
    audit_db: AsyncSession,
    task: ExportTask,
    files: Files,
    download: Download,
    made: str,
    answers: list[tuple[str, Any]],
) -> None:
    """Scenarios: 30 日的界線, 一年的界線, 閏日匯出的記錄, 今天是閏日, 閏日隔天才滿一年."""
    export_id = await add_export(audit_db, task, files, at=_at(made))

    got = [(moment, await _answer(download, export_id, _at(moment))) for moment, _ in answers]

    assert got == answers


async def test_the_limits_of_an_export_without_a_file(
    audit_db: AsyncSession, task: ExportTask, download: Download
) -> None:
    """Scenarios: 一小時的界線, 沒有匯出時間的記錄."""
    asked = _at("2027-03-05T08:00:00")
    waiting = await add_export(audit_db, task, at=asked)
    failed = await add_export(audit_db, task, at=asked, failure_code="source_unreadable")

    second = timedelta(seconds=1)
    hour, year = asked + timedelta(hours=1), _at("2028-03-05T08:00:00")
    assert await _answer(download, waiting, hour - second) is TaskExportNotReadyError
    assert await _answer(download, waiting, hour) is TaskExportFailedError
    assert await _answer(download, failed, year - second) is TaskExportFailedError
    assert await _answer(download, failed, year) is NotFoundError


async def test_the_first_reason_is_the_one_that_is_told(
    audit_db: AsyncSession, task: ExportTask, files: Files, download: Download
) -> None:
    """Scenario: 同時符合好幾種原因."""
    now = utc_now()
    old = now - timedelta(days=31)
    gone = await add_export(audit_db, task, files, at=old)
    for path in stored(files.root):
        path.unlink()
    exports = {
        "expired": await add_export(audit_db, task, files, at=old),
        "source": await add_export(audit_db, task, files, source_deleted=True),
        "source and expired": await add_export(audit_db, task, files, at=old, source_deleted=True),
        "expired and gone": gone,
        "failed": await add_export(audit_db, task, failure_code="store_failed"),
        "too large": await add_export(audit_db, task, failure_code="too_large"),
        "processing": await add_export(audit_db, task),
    }
    before = {name: await _answer(download, each, now) for name, each in exports.items()}
    await set_member(audit_db, task, task.leader, "removed")
    after = {name: await _answer(download, each, now) for name, each in exports.items()}

    assert before == {
        "expired": TaskExportExpiredError,
        "source": TaskExportSourceDeletedError,
        "source and expired": TaskExportSourceDeletedError,
        "expired and gone": TaskExportExpiredError,
        "failed": TaskExportFailedError,
        "too large": TaskExportTooLargeError,
        "processing": TaskExportNotReadyError,
    }
    assert set(after.values()) == {TaskExportRevokedError}
    assert files.asked == 0
    assert await audits(audit_db) == []


async def test_what_cannot_be_seen_is_not_found(
    audit_db: AsyncSession, task: ExportTask, files: Files, download: Download
) -> None:
    elsewhere = await export_task(audit_db, "two")
    foreign = await add_export(audit_db, elsewhere, files)

    for export_id in (foreign, uuid.uuid4(), "not-a-uuid", "", "１" * 32):
        assert await _answer(download, export_id, utc_now()) is NotFoundError
    assert download.authorized == []


async def _changed_while_verifying(
    download: Download, export_id: uuid.UUID, change: Change
) -> type[AppError]:
    download.meanwhile = change
    with pytest.raises(AppError) as refused:
        await download(export_id)
    return type(refused.value)


async def test_an_export_revoked_or_stopped_while_verifying_is_refused(
    audit_db: AsyncSession, task: ExportTask, files: Files, download: Download
) -> None:
    """Scenario: 核對途中被撤銷或到期 (revoked, source deleted)."""
    export_id = await add_export(audit_db, task, files)
    stopped = await add_export(audit_db, task, files)

    async def stop() -> None:
        await TaskExportService(audit_db, files).stop_source_deleted(
            task.task_id, stopped, AuditActor.system()
        )

    async def remove() -> None:
        await set_member(audit_db, task, task.leader, "removed")

    assert await _changed_while_verifying(download, stopped, stop) is TaskExportSourceDeletedError
    assert await _changed_while_verifying(download, export_id, remove) is TaskExportRevokedError
    assert len(files.opened) == 2
    assert all(stream.closed for stream in files.opened)
    assert [entry[0] for entry in await audits(audit_db)] == ["task_export.source_deleted"]


async def test_an_export_that_expires_while_verifying_is_refused(
    audit_db: AsyncSession, task: ExportTask, files: Files, download: Download
) -> None:
    """Scenario: 核對途中被撤銷或到期 (expired)."""
    export_id = await add_export(audit_db, task, files, at=_at("2027-01-01T08:00:00"))
    end = _at("2027-01-31T08:00:00")
    moments = [end - timedelta(microseconds=1), end]

    with pytest.raises(TaskExportExpiredError):
        await download(export_id, clock=lambda: moments.pop(0) if len(moments) > 1 else end)

    assert len(files.opened) == 1
    assert files.opened[0].closed
    assert await audits(audit_db) == []


@pytest.mark.parametrize("damaged", [False, True])
async def test_the_caller_is_authorised_again_under_the_lock_and_before_any_reason(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: Files,
    root: Path,
    damaged: bool,
) -> None:
    export_id = await add_export(audit_db, task, files)
    download = Download(migrated_engine, task, files)
    sent: list[str] = []
    seen: list[int] = []

    async def lose() -> None:
        await set_member(audit_db, task, task.leader, "removed")
        if damaged:
            stored(root)[0].unlink()
        event.listen(migrated_engine.sync_engine, "before_cursor_execute", watch)

    def watch(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        sent.append(" ".join(statement.split()))
        seen.append(len(download.authorized))

    download.meanwhile = lose
    download.refusal = PermissionDeniedError()
    try:
        with pytest.raises(PermissionDeniedError) as refused:
            await download(export_id)
    finally:
        event.remove(migrated_engine.sync_engine, "before_cursor_execute", watch)

    assert refused.value is download.refusal
    assert len(download.authorized) == 1
    assert [statement.split()[:2] for statement in sent] == [["UPDATE", "task_export"]]
    assert seen == [0]
    assert all(stream.closed for stream in files.opened)
    assert await audits(audit_db) == []


async def test_a_damaged_file_is_told_last(
    audit_db: AsyncSession, task: ExportTask, files: Files, root: Path, download: Download
) -> None:
    export_id = await add_export(audit_db, task, files)
    before = await record(audit_db, export_id)
    stored(root)[0].unlink()

    with pytest.raises(TaskExportDamagedError) as refused:
        await download(export_id)

    assert refused.value.already_logged
    assert len(download.authorized) == 1
    assert await record(audit_db, export_id) == before
    assert await audits(audit_db) == []


async def test_a_storage_that_cannot_be_used_is_a_fault(
    audit_db: AsyncSession, task: ExportTask, files: Files, root: Path, download: Download
) -> None:
    export_id = await add_export(audit_db, task, files)
    make_unsafe(root)
    try:
        with pytest.raises(UploadStorageError):
            await download(export_id)
    finally:
        make_safe(root)

    assert download.authorized == []
    assert await audits(audit_db) == []


async def test_nothing_is_verified_for_somebody_who_left(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, task: ExportTask, files: Files
) -> None:
    export_id = await add_export(audit_db, task, files)

    async def gone() -> bool:
        return False

    async def never() -> AccessGrant:
        pytest.fail("the caller was authorised again")

    async with session_of(migrated_engine) as db:
        limiter = CapacityLimiter(2)
        service = TaskExportDownloadService(db, files, limiter)
        assert await service.open(grant_of(task), str(export_id), gone, never) is None

    assert files.asked == 0
    assert limiter.borrowed_tokens == 0
    assert await audits(audit_db) == []


async def test_a_place_is_held_and_no_connection_while_verifying(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, task: ExportTask, files: Files
) -> None:
    export_id = await add_export(audit_db, task, files)
    limiter = CapacityLimiter(2)
    seen: list[tuple[float, bool]] = []

    async with session_of(migrated_engine) as db:

        async def look() -> bool:
            seen.append((limiter.borrowed_tokens, db.in_transaction()))
            return True

        async def again() -> AccessGrant:
            seen.append((limiter.borrowed_tokens, db.in_transaction()))
            return grant_of(task)

        service = TaskExportDownloadService(db, files, limiter)
        assert await service.open(grant_of(task), str(export_id), look, again) is not None
        assert not db.in_transaction()

    assert seen == [(1, False), (0, True)]


async def test_a_download_that_cannot_be_recorded_is_not_delivered(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: Files,
    download: Download,
) -> None:
    export_id = await add_export(audit_db, task, files)

    def refuse(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        if statement.startswith("INSERT INTO audit_events"):
            raise RuntimeError("CANARY-refused")

    event.listen(migrated_engine.sync_engine, "before_cursor_execute", refuse)
    try:
        with pytest.raises(RuntimeError):
            await download(export_id)
    finally:
        event.remove(migrated_engine.sync_engine, "before_cursor_execute", refuse)

    assert files.opened[0].closed
    assert await audits(audit_db) == []
