"""The daily sweep of stored dataset files (spec dataset-ingestion "沒有人用的檔案每天清掉")."""

import io
import logging
import os
import uuid
from collections.abc import Callable, Iterator
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import create_celery_app
from app.core.clock import utc_now
from app.core.upload_listing import UploadListing
from app.core.upload_storage import UploadPolicy, UploadScope, UploadStorage, UploadStorageError
from app.core.worker_db import WorkerDatabase
from app.modules.dataset import tasks
from app.modules.dataset.repository import StoredReferenceRepository
from app.modules.dataset.service.orphan_files import (
    OrphanFileOutcome,
    OrphanFilePolicy,
    OrphanFileService,
)
from app.modules.dataset.stored_files import REVIEW_NAMESPACE, SOURCE_NAMESPACE
from tests.conftest import make_test_database_settings, make_test_settings
from tests.factories.datasets import Imported
from tests.integration.dataset_rows import batch_row, read_rows, seal, version_row
from tests.integration.revision_rows import write_rows
from tests.support.task_create import stored_files

pytestmark = pytest.mark.integration

ANYTHING = UploadPolicy(1024, {".json": "application/json"}, lambda _stream, _type: True)


@pytest.fixture
def worker(tmp_path: Path) -> Iterator[WorkerDatabase]:
    database = WorkerDatabase(make_test_database_settings(tmp_path))
    try:
        yield database
    finally:
        database.dispose()


def _leave(root: Path, *, namespace: str = SOURCE_NAMESPACE, publish: bool = True) -> Path:
    """Store a file no batch refers to and return its batch directory."""
    owner = uuid.uuid4().hex
    batch = UploadStorage(root).begin(UploadScope(namespace, owner))
    batch.stage(io.BytesIO(b"[]"), "CANARY-FILE.json", ANYTHING)
    if publish:
        batch.publish()
    [directory] = (root / namespace / owner).iterdir()
    return directory


def _age(path: Path, now: datetime, hours: int) -> None:
    moment = (now - timedelta(hours=hours)).timestamp()
    for entry in (*sorted(path.rglob("*"), reverse=True), path):
        os.utime(entry, (moment, moment))


def _sweep(
    worker: WorkerDatabase,
    root: Path,
    now: datetime,
    storage: UploadStorage | None = None,
    **policy: int,
) -> OrphanFileOutcome:
    with worker.session() as db:
        return OrphanFileService(
            db,
            storage=storage or UploadStorage(root),
            listing=UploadListing(root),
            policy=OrphanFilePolicy(**policy),  # type: ignore[arg-type]
            clock=lambda: now,
        ).sweep()


async def test_what_a_failed_creation_left_is_gone_the_next_day(
    audited_engine: AsyncEngine,
    db: AsyncSession,
    base: Imported,
    root: Path,
    worker: WorkerDatabase,
) -> None:
    """Scenario: 結果不明時留下的檔案隔天清掉; [05-03-S42] (the daily sweep's part)."""
    await db.rollback()
    now = utc_now()
    used, rows = set(stored_files(root)), await read_rows(audited_engine)
    left = [
        _leave(root),
        _leave(root, namespace=REVIEW_NAMESPACE),
        _leave(root, publish=False),
    ]
    _age(root / SOURCE_NAMESPACE, now, 25)
    _age(root / REVIEW_NAMESPACE, now, 25)

    outcome = _sweep(worker, root, now)

    assert outcome == OrphanFileOutcome(seen=5, deleted=3, failed=0, complete=True)
    assert not any(directory.exists() for directory in left)
    assert set(stored_files(root)) == used
    assert await read_rows(audited_engine) == rows


def _key() -> str:
    return f"{uuid.uuid4().hex}-{uuid.uuid4().hex}"


async def _old_versions(
    engine: AsyncEngine, base: Imported, user_id: uuid.UUID, number: int, kept: dict[str, str]
) -> None:
    """Write sealed versions that all keep one file with its document, and add one of their own."""
    parent = base.version_id
    for version_no in range(2, number + 2):
        version = version_row(
            base.dataset_id, user_id, version_no=version_no, parent_version_id=parent
        )
        rows = [
            batch_row(version["id"], user_id, source_ordinal=ordinal)
            | {"source_ref": source, "review_evidence": {"object_key": document}}
            for ordinal, (source, document) in enumerate(
                [(kept["source"], kept["document"]), (_key(), _key())], start=1
            )
        ]
        async with engine.begin() as conn:
            await write_rows(conn, "dataset_version", [version])
            await write_rows(conn, "dataset_import_batch", rows)
            await seal(conn, version["id"])
        parent = version["id"]


async def test_only_the_references_of_the_files_at_hand_are_read(
    audited_engine: AsyncEngine,
    db: AsyncSession,
    base: Imported,
    user_id: uuid.UUID,
    worker: WorkerDatabase,
) -> None:
    """A dataset may have any number of versions; each file at hand is told once at most."""
    await db.rollback()
    kept = {"source": _key(), "document": _key()}
    await _old_versions(audited_engine, base, user_id, 40, kept)
    batches = {key.partition("-")[0] for key in (*kept.values(), _key())}
    sent: list[str] = []

    def watch(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        sent.append(" ".join(statement.split()))

    event.listen(Engine, "before_cursor_execute", watch)
    try:
        with worker.session() as session:
            references = StoredReferenceRepository(session)
            found = references.object_keys({base.dataset_id}, batches)
            elsewhere = references.object_keys({uuid.uuid4()}, batches)
    finally:
        event.remove(Engine, "before_cursor_execute", watch)

    assert found == set(kept.values())
    assert elsewhere == set()
    assert all(each.startswith("SELECT DISTINCT") for each in sent if "source_ref" in each)


async def test_files_that_an_old_version_uses_are_kept(
    audited_engine: AsyncEngine,
    db: AsyncSession,
    base: Imported,
    user_id: uuid.UUID,
    root: Path,
    worker: WorkerDatabase,
) -> None:
    await db.rollback()
    keys = {}
    for name, namespace in (("source", SOURCE_NAMESPACE), ("document", REVIEW_NAMESPACE)):
        batch = UploadStorage(root).begin(UploadScope(namespace, base.dataset_id.hex))
        keys[name] = batch.stage(io.BytesIO(b"[]"), "kept.json", ANYTHING).object_key
        batch.publish()
        _age(root / namespace, utc_now(), 25)
    await _old_versions(audited_engine, base, user_id, 3, keys)
    used = set(stored_files(root))

    outcome = _sweep(worker, root, utc_now())

    assert (outcome.deleted, outcome.complete) == (0, True)
    assert set(stored_files(root)) == used


def test_files_younger_than_a_day_are_left_alone(
    dataset_engine: AsyncEngine, root: Path, worker: WorkerDatabase
) -> None:
    """Scenario: 還在建立中的檔案不刪."""
    now = utc_now()
    young = _leave(root)
    _age(young, now, 23)

    assert _sweep(worker, root, now) == OrphanFileOutcome(0, 0, 0, True)
    assert young.exists()


def test_a_run_stops_at_its_limit_and_the_next_goes_on(
    dataset_engine: AsyncEngine, root: Path, worker: WorkerDatabase
) -> None:
    now = utc_now()
    for _ in range(5):
        _leave(root)
    _age(root / SOURCE_NAMESPACE, now, 25)

    first = _sweep(worker, root, now, max_deletes=3, page_size=2)
    second = _sweep(worker, root, now, max_deletes=3, page_size=2)

    assert (first.deleted, first.complete) == (3, False)
    assert (second.deleted, second.complete) == (2, True)
    assert stored_files(root) == []


class _FailsOnce(UploadStorage):
    def __init__(self, root: Path) -> None:
        super().__init__(root)
        self.failures = 1

    def delete_batch(self, scope: UploadScope, batch: str):  # type: ignore[no-untyped-def]
        if self.failures:
            self.failures -= 1
            raise UploadStorageError("delete_failed")
        return super().delete_batch(scope, batch)


def test_a_batch_that_fails_is_tried_again_the_next_day(
    dataset_engine: AsyncEngine, root: Path, worker: WorkerDatabase
) -> None:
    now = utc_now()
    for _ in range(2):
        _leave(root)
    _age(root / SOURCE_NAMESPACE, now, 25)

    first = _sweep(worker, root, now, storage=_FailsOnce(root))
    second = _sweep(worker, root, now)

    assert (first.deleted, first.failed) == (1, 1)
    assert (second.deleted, second.failed) == (1, 0)


def test_the_time_budget_ends_a_run(
    dataset_engine: AsyncEngine, root: Path, worker: WorkerDatabase
) -> None:
    now = utc_now()
    _age(_leave(root), now, 25)
    ticks: Callable[[], float] = iter([0.0, 1_000.0, 1_000.0]).__next__
    with worker.session() as db:
        outcome = OrphanFileService(
            db,
            storage=UploadStorage(root),
            listing=UploadListing(root),
            clock=lambda: now,
            timer=ticks,
        ).sweep()

    assert outcome == OrphanFileOutcome(0, 0, 0, False)


def test_the_daily_job_logs_counts_only(
    dataset_engine: AsyncEngine,
    root: Path,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 清理的紀錄不含檔案資訊."""
    now = utc_now()
    left = [_leave(root) for _ in range(3)]
    _age(root / SOURCE_NAMESPACE, now, 25)
    # nosemgrep: label-suite-test-self-mock-object -- T4 fault injection, design D3
    monkeypatch.setattr(tasks, "UploadStorage", _FailsOnce)
    app = create_celery_app(make_test_settings(tmp_path))

    with caplog.at_level(logging.INFO, logger="app"):
        app.tasks[tasks.SWEEP_ORPHAN_DATASET_FILES].apply(throw=True)

    lines = [r.getMessage() for r in caplog.records if r.name == tasks.__name__]
    assert lines == ["datasetFileSweep seen=3 deleted=2 failed=1 complete=true"]
    assert "CANARY-FILE" not in caplog.text and str(root) not in caplog.text
    for directory in left:
        assert directory.name not in caplog.text and directory.parent.name not in caplog.text
