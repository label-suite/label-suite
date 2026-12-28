"""An export whose file cannot be stored has failed at once (export-files 5.4; design D3)."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.export_files import ExportFileStore
from app.modules.task.service import TaskExportService, TaskExportStoreError
from tests.support.failing_writes import failing_commit, writes_of
from tests.support.task_exports import (
    BODY,
    ExportTask,
    add_export,
    audits,
    content_of,
    export_task,
    private_root,
    record,
    session_of,
    stored,
)

pytestmark = pytest.mark.integration


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return private_root(tmp_path)


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    return await export_task(audit_db)


@contextmanager
def _once(engine: Engine, act: Callable[[Any], None]) -> Iterator[None]:
    """Run ``act`` instead of the next commit, then lose the connection."""
    done: list[bool] = []

    def commit(connection: Any) -> None:
        if not done:
            done.append(True)
            act(connection)
            connection.invalidate()
            raise ConnectionResetError("CANARY-lost the connection")

    event.listen(engine, "commit", commit)
    try:
        yield
    finally:
        event.remove(engine, "commit", commit)
    assert done


async def test_a_file_that_cannot_be_written_fails_the_export(
    audit_db: AsyncSession, task: ExportTask, root: Path
) -> None:
    """Scenario: 檔案寫不進去."""
    export_id = await add_export(audit_db, task)

    def meddling() -> Iterator[bytes]:
        yield BODY
        [staged] = stored(root)
        (staged.parent / "stranger").write_bytes(b"")

    with pytest.raises(TaskExportStoreError) as raised:
        await TaskExportService(audit_db, ExportFileStore(root)).store(
            export_id, content_of(chunks=meddling()), task.actor
        )

    assert raised.value.__suppress_context__ or raised.value.__context__ is None
    row = await record(audit_db, export_id)
    assert (row["status"], row["failure_code"]) == ("failed", "store_failed")
    assert stored(root) == []
    assert await audits(audit_db) == []


async def test_a_commit_that_was_not_applied_fails_the_export(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, task: ExportTask, root: Path
) -> None:
    """Scenario: 確認時失敗而且沒有成立."""
    export_id = await add_export(audit_db, task)

    async with session_of(migrated_engine) as db:
        with (
            _once(migrated_engine.sync_engine, lambda _connection: None),
            pytest.raises(TaskExportStoreError) as raised,
        ):
            await TaskExportService(db, ExportFileStore(root)).store(
                export_id, content_of(), task.actor
            )

    assert raised.value.__suppress_context__ or raised.value.__context__ is None
    row = await record(audit_db, export_id)
    assert (row["status"], row["failure_code"]) == ("failed", "store_failed")
    assert stored(root) == []
    assert await audits(audit_db) == []


async def test_a_commit_that_was_applied_keeps_the_export(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, task: ExportTask, root: Path
) -> None:
    """Scenario: 確認其實已經成立."""
    export_id = await add_export(audit_db, task)

    def applied(connection: Any) -> None:
        connection.connection.commit()

    async with session_of(migrated_engine) as db:
        with _once(migrated_engine.sync_engine, applied):
            result = await TaskExportService(db, ExportFileStore(root)).store(
                export_id, content_of(), task.actor
            )

    assert (result.state, result.failure_code) == ("ready", None)
    assert (await record(audit_db, export_id))["status"] == "ready"
    [file] = stored(root)
    assert file.read_bytes() == BODY
    assert [entry[0] for entry in await audits(audit_db)] == ["task_export.created"]


async def test_a_database_that_is_down_leaves_the_export_to_the_hour(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, task: ExportTask, root: Path
) -> None:
    """Scenario: 資料庫完全不能用: every commit fails, so the file waits for the clean-up."""
    export_id = await add_export(audit_db, task)
    before = await record(audit_db, export_id)

    async with session_of(migrated_engine) as db:
        with failing_commit(migrated_engine.sync_engine), pytest.raises(TaskExportStoreError):
            await TaskExportService(db, ExportFileStore(root)).store(
                export_id, content_of(), task.actor
            )

    assert await record(audit_db, export_id) == before
    assert len(stored(root)) == 1
    assert await audits(audit_db) == []


async def test_a_file_no_commit_was_sent_for_is_deleted(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, task: ExportTask, root: Path
) -> None:
    """Scenario: 資料庫完全不能用: not even the change could be written."""
    export_id = await add_export(audit_db, task)
    before = await record(audit_db, export_id)

    def refuse(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if statement.startswith("UPDATE task_export"):
            raise ConnectionResetError("CANARY-lost the connection")

    engine = migrated_engine.sync_engine
    event.listen(engine, "before_cursor_execute", refuse)
    try:
        async with session_of(migrated_engine) as db:
            with pytest.raises(TaskExportStoreError):
                await TaskExportService(db, ExportFileStore(root)).store(
                    export_id, content_of(), task.actor
                )
    finally:
        event.remove(engine, "before_cursor_execute", refuse)

    assert await record(audit_db, export_id) == before
    assert stored(root) == []


async def test_a_file_over_the_limit_while_the_database_is_down_is_a_fault(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, task: ExportTask, root: Path
) -> None:
    export_id = await add_export(audit_db, task)

    async with session_of(migrated_engine) as db:
        with failing_commit(migrated_engine.sync_engine), pytest.raises(TaskExportStoreError):
            await TaskExportService(db, ExportFileStore(root, max_bytes=3)).store(
                export_id, content_of(), task.actor
            )

    assert (await record(audit_db, export_id))["status"] == "processing"
    assert stored(root) == []


async def test_an_export_without_its_audit_record_has_failed(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, task: ExportTask, root: Path
) -> None:
    """Scenario: 匯出成功或停止下載的稽核失敗 (the export)."""
    export_id = await add_export(audit_db, task)

    async with session_of(migrated_engine) as db:
        with (
            writes_of(migrated_engine.sync_engine, fail_at=2) as writes,
            pytest.raises(TaskExportStoreError),
        ):
            await TaskExportService(db, ExportFileStore(root)).store(
                export_id, content_of(), task.actor
            )

    assert writes == ["task_export", "audit_events", "task_export"]
    row = await record(audit_db, export_id)
    assert (row["status"], row["failure_code"]) == ("failed", "store_failed")
    assert stored(root) == []
    assert await audits(audit_db) == []
