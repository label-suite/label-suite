"""Making an export in the background, on the worker's own sync session (export-files 5.5)."""

import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import Session

from app.core.audit import AuditActor
from app.core.clock import utc_now
from app.core.worker_db import WorkerDatabase
from app.modules.task.export_files import ExportFileStore
from app.modules.task.service import (
    TaskExportService,
    TaskExportStoreError,
    TaskExportWorkerService,
)
from tests.conftest import make_test_database_settings
from tests.support.task_exports import (
    BODY,
    ExportTask,
    add_export,
    archive,
    audits,
    content_of,
    export_task,
    grant_of,
    private_root,
    record,
    request_of,
    stored,
)

pytestmark = pytest.mark.integration

HOUR = timedelta(hours=1)


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return private_root(tmp_path)


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    return await export_task(audit_db)


@pytest.fixture
async def worker(task: ExportTask, tmp_path: Path) -> AsyncIterator[Session]:
    """Yield the session a background job gets."""
    database = WorkerDatabase(make_test_database_settings(tmp_path))
    with database.session() as session:
        yield session
    database.dispose()


async def test_the_job_reads_what_was_asked_for_and_stores_it(
    audit_db: AsyncSession, task: ExportTask, worker: Session, root: Path
) -> None:
    files = ExportFileStore(root)
    request = request_of(task, is_background=True)
    ticket = await TaskExportService(audit_db, files).begin(grant_of(task), request)
    service = TaskExportWorkerService(worker, files)

    pending = service.load(ticket.export_id)
    assert pending is not None
    assert pending.request == request
    assert (pending.export_id, pending.task_id) == (ticket.export_id, task.task_id)
    assert pending.requested_by_user_id == task.leader
    result = service.store(ticket.export_id, content_of(), task.actor)

    assert (result.state, result.failure_code, result.is_revoked) == ("ready", None, False)
    [file] = stored(root)
    assert file.read_bytes() == BODY
    assert (await record(audit_db, ticket.export_id))["status"] == "ready"
    assert [entry[:2] for entry in await audits(audit_db)] == [("task_export.created", task.leader)]


async def test_an_export_that_has_ended_is_not_made_again(
    audit_db: AsyncSession, task: ExportTask, worker: Session, root: Path
) -> None:
    files = ExportFileStore(root)
    ready = await add_export(audit_db, task, files)
    failed = await add_export(audit_db, task, failure_code="too_large")
    overdue = await add_export(audit_db, task, at=utc_now() - HOUR)
    before = [await record(audit_db, export) for export in (ready, failed, overdue)]
    kept = stored(root)
    service = TaskExportWorkerService(worker, files)

    ended = []
    for export_id in (ready, failed, overdue):
        assert service.load(export_id) is None
        assert service.fail(export_id, "source_unreadable") is False
        result = service.store(export_id, content_of(), task.actor)
        ended.append((result.state, result.failure_code))

    assert ended == [("ready", None), ("failed", "too_large"), ("failed", "overdue")]
    assert [await record(audit_db, export) for export in (ready, failed, overdue)] == before
    assert stored(root) == kept


async def test_an_export_that_does_not_exist_is_refused(
    task: ExportTask, worker: Session, root: Path
) -> None:
    """Scenario: 不存在的識別碼."""
    service = TaskExportWorkerService(worker, ExportFileStore(root))

    for act in (
        lambda: service.load(uuid.uuid4()),
        lambda: service.store(uuid.uuid4(), content_of(), task.actor),
        lambda: service.fail(uuid.uuid4(), "source_unreadable"),
    ):
        with pytest.raises(ValueError, match="no such export"):
            act()
    assert stored(root) == []


async def test_only_who_asked_for_an_export_stores_it(
    audit_db: AsyncSession, task: ExportTask, worker: Session, root: Path
) -> None:
    export_id = await add_export(audit_db, task)
    service = TaskExportWorkerService(worker, ExportFileStore(root))

    for actor in (AuditActor.user(task.other, "user"), AuditActor.system()):
        with pytest.raises(ValueError, match="actor"):
            service.store(export_id, content_of(), actor)

    assert (await record(audit_db, export_id))["status"] == "processing"
    assert stored(root) == []


async def test_every_failure_of_the_job_ends_as_in_a_request(
    audit_db: AsyncSession, task: ExportTask, worker: Session, root: Path
) -> None:
    large, faulty, reported, theirs = [await add_export(audit_db, task) for _ in range(4)]
    service = TaskExportWorkerService(worker, ExportFileStore(root, max_bytes=len(BODY)))
    error = LookupError("CANARY-theirs")

    def meddling() -> Iterator[bytes]:
        yield BODY
        [staged] = stored(root)
        (staged.parent / "stranger").write_bytes(b"")

    def broken() -> Iterator[bytes]:
        yield BODY[:3]
        raise error

    result = service.store(large, content_of(BODY, b"y"), task.actor)
    assert (result.state, result.failure_code) == ("failed", "too_large")
    with pytest.raises(TaskExportStoreError):
        service.store(faulty, content_of(chunks=meddling()), task.actor)
    assert service.fail(reported, "source_unreadable") is True
    with pytest.raises(LookupError) as raised:
        service.store(theirs, content_of(chunks=broken()), task.actor)

    assert raised.value is error
    assert stored(root) == []
    rows = [await record(audit_db, export) for export in (large, faulty, reported, theirs)]
    assert [(row["status"], row["failure_code"]) for row in rows] == [
        ("failed", "too_large"),
        ("failed", "store_failed"),
        ("failed", "source_unreadable"),
        ("processing", None),
    ]


async def test_the_result_tells_whether_the_export_is_revoked(
    audit_db: AsyncSession, task: ExportTask, worker: Session, root: Path
) -> None:
    export_id = await add_export(audit_db, task)
    await archive(audit_db, task)

    result = TaskExportWorkerService(worker, ExportFileStore(root)).store(
        export_id, content_of(), task.actor
    )

    assert (result.state, result.is_revoked) == ("ready", True)


async def test_the_worker_holds_no_transaction_while_the_content_is_made(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    worker: Session,
    root: Path,
) -> None:
    export_id = await add_export(audit_db, task)
    open_ones: list[bool] = []

    def watched() -> Iterator[bytes]:
        open_ones.append(worker.in_transaction())
        yield BODY

    TaskExportWorkerService(worker, ExportFileStore(root)).store(
        export_id, content_of(chunks=watched()), task.actor
    )

    assert open_ones == [False]
