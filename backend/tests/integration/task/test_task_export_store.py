"""Storing the file of an export: a record is ready only with its file (export-files 5.4)."""

import asyncio
import hashlib
import uuid
from collections.abc import Iterator
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditActor
from app.core.clock import Clock, utc_now
from app.modules.task.export_files import ExportFileStore
from app.modules.task.export_rules import ExportContent, ExportResult
from app.modules.task.service import TaskExportService
from tests.support.task_exports import (
    BODY,
    NAME,
    ExportTask,
    add_export,
    audits,
    content_of,
    export_task,
    exports,
    grant_of,
    private_root,
    record,
    request_of,
    session_of,
    set_member,
    stored,
)

pytestmark = pytest.mark.integration

HOUR = timedelta(hours=1)


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return private_root(tmp_path)


async def _begun(service: TaskExportService, task: ExportTask) -> uuid.UUID:
    return (await service.begin(grant_of(task), request_of(task))).export_id


def _unread(**changes: Any) -> ExportContent:
    """Return content that fails the test when anybody reads it."""

    def chunks() -> Iterator[bytes]:
        pytest.fail("the content was read")
        yield b""

    return content_of(**({"chunks": chunks()} | changes))


async def test_an_export_is_ready_only_once_its_file_is_stored(
    audit_db: AsyncSession, migrated_engine: AsyncEngine, root: Path
) -> None:
    """Scenarios: 匯出檔存好才標成可下載, 三種動作的稽核 (the first)."""
    task = await export_task(audit_db)
    loop = asyncio.get_running_loop()
    seen: list[dict[str, Any]] = []

    async def read_elsewhere() -> dict[str, Any]:
        async with session_of(migrated_engine) as db:
            return await record(db, export_id)

    def chunks() -> Iterator[bytes]:
        yield BODY[:10]
        seen.append(asyncio.run_coroutine_threadsafe(read_elsewhere(), loop).result(30))
        yield BODY[10:]

    service = TaskExportService(audit_db, ExportFileStore(root))
    export_id = await _begun(service, task)
    content = content_of(chunks=chunks(), row_count=lambda: 3)
    result = await service.store(export_id, content, task.actor)

    assert result == ExportResult(export_id, "ready", None, is_revoked=False)
    after = await record(audit_db, export_id)
    names = ("exported_at", "row_count", "original_filename", "expires_at", "artifact_ref")
    assert [seen[0][name] for name in ("status", *names)] == ["processing", *([None] * 5)]
    assert (after["status"], after["row_count"], after["original_filename"]) == ("ready", 3, NAME)
    assert after["artifact_sha256"] == hashlib.sha256(BODY).hexdigest()
    assert after["artifact_size_bytes"] == len(BODY)
    assert after["exported_at"] == content.exported_at
    assert after["expires_at"] == content.exported_at + timedelta(days=30)
    assert [file.read_bytes() for file in stored(root)] == [BODY]
    assert await audits(audit_db) == [
        ("task_export.created", task.leader, {"format": "json", "row_count": 3})
    ]


async def test_the_rows_are_counted_once_the_content_is_used_up(
    account_db: AsyncSession, root: Path
) -> None:
    task = await export_task(account_db)
    service = TaskExportService(account_db, ExportFileStore(root))
    export_id = await _begun(service, task)
    rows = iter(range(5))
    content = content_of(
        chunks=(str(row).encode() for row in rows), row_count=lambda: 5 - len(list(rows))
    )

    await service.store(export_id, content, task.actor)

    assert (await record(account_db, export_id))["row_count"] == 5


async def test_an_export_without_rows_is_stored(account_db: AsyncSession, root: Path) -> None:
    """Scenario: 零筆的匯出照樣存檔."""
    task = await export_task(account_db)
    service = TaskExportService(account_db, ExportFileStore(root))
    export_id = await _begun(service, task)

    result = await service.store(
        export_id, content_of(b'{"rows": []}', row_count=lambda: 0), task.actor
    )

    assert result.state == "ready"
    assert (await record(account_db, export_id))["row_count"] == 0


@pytest.mark.parametrize("where", ["chunks", "row_count"])
async def test_the_producers_error_leaves_the_export_to_be_stored_again(
    audit_db: AsyncSession, root: Path, where: str
) -> None:
    """Scenario: 內容產生到一半出錯."""
    task = await export_task(audit_db)
    service = TaskExportService(audit_db, ExportFileStore(root))
    export_id = await _begun(service, task)
    before = await record(audit_db, export_id)
    error = LookupError("CANARY-theirs")

    def broken() -> Iterator[bytes]:
        yield BODY[:10]
        raise error

    def no_rows() -> int:
        raise error

    content = content_of(**{where: broken() if where == "chunks" else no_rows})
    with pytest.raises(LookupError) as raised:
        await service.store(export_id, content, task.actor)

    assert raised.value is error
    assert stored(root) == []
    assert await record(audit_db, export_id) == before
    assert await audits(audit_db) == []
    assert (await service.store(export_id, content_of(), task.actor)).state == "ready"


async def test_a_ready_export_never_changes(audit_db: AsyncSession, root: Path) -> None:
    """Scenario: 已經可下載的不能再改."""
    task = await export_task(audit_db)
    service = TaskExportService(audit_db, ExportFileStore(root))
    export_id = await _begun(service, task)
    await service.store(export_id, content_of(), task.actor)
    before, files = await record(audit_db, export_id), stored(root)

    again = await service.store(export_id, _unread(file_name="b.json"), task.actor)

    assert (again.state, again.failure_code) == ("ready", None)
    assert await service.fail(export_id, "source_unreadable") is False
    assert await record(audit_db, export_id) == before
    assert stored(root) == files
    assert len(await audits(audit_db)) == 1


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("file_name", "../a.json"),
        ("file_name", "a b.json"),
        ("file_name", "a.txt"),
        ("file_name", "a" * 121 + ".json"),
        ("exported_at", -timedelta(days=1)),
        ("exported_at", timedelta(days=1)),
    ],
)
async def test_content_against_the_rules_stores_nothing(
    account_db: AsyncSession, root: Path, field: str, value: str | timedelta
) -> None:
    """Scenario: 存檔時的資料不合規則."""
    task = await export_task(account_db)
    service = TaskExportService(account_db, ExportFileStore(root))
    export_id = await _begun(service, task)
    before = await record(account_db, export_id)
    given: Any = utc_now() + value if isinstance(value, timedelta) else value

    with pytest.raises(ValueError, match=rf"\Ainvalid export content: {field}\Z"):
        await service.store(export_id, _unread(**{field: given}), task.actor)

    assert await record(account_db, export_id) == before
    assert stored(root) == []


async def test_a_number_of_rows_below_zero_stores_nothing(
    account_db: AsyncSession, root: Path
) -> None:
    task = await export_task(account_db)
    service = TaskExportService(account_db, ExportFileStore(root))
    export_id = await _begun(service, task)

    with pytest.raises(ValueError, match="row_count"):
        await service.store(export_id, content_of(row_count=lambda: -1), task.actor)

    assert (await record(account_db, export_id))["status"] == "processing"
    assert stored(root) == []


@pytest.mark.parametrize("code", ["Bad Code", "a" * 65])
async def test_a_failure_code_against_the_rules_is_refused(
    account_db: AsyncSession, root: Path, code: str
) -> None:
    """Scenario: 失敗代碼不合規則."""
    task = await export_task(account_db)
    service = TaskExportService(account_db, ExportFileStore(root))
    export_id = await _begun(service, task)

    with pytest.raises(ValueError, match="invalid failure code"):
        await service.fail(export_id, code)

    assert (await record(account_db, export_id))["status"] == "processing"


async def test_a_failure_is_reported_once(audit_db: AsyncSession, root: Path) -> None:
    task = await export_task(audit_db)
    service = TaskExportService(audit_db, ExportFileStore(root))
    export_id = await _begun(service, task)

    assert await service.fail(export_id, "source_unreadable") is True
    after = await record(audit_db, export_id)
    assert await service.fail(export_id, "something_else") is False
    result = await service.store(export_id, _unread(), task.actor)

    assert (after["status"], after["failure_code"]) == ("failed", "source_unreadable")
    assert (result.state, result.failure_code) == ("failed", "source_unreadable")
    assert await record(audit_db, export_id) == after
    assert stored(root) == []
    assert await audits(audit_db) == []


async def test_a_file_may_fill_the_limit_and_not_exceed_it(
    account_db: AsyncSession, root: Path
) -> None:
    """Scenario: 剛好等於上限與多一個位元組."""
    task = await export_task(account_db)
    service = TaskExportService(account_db, ExportFileStore(root, max_bytes=1_000))
    full, over = await _begun(service, task), await _begun(service, task)

    fits = await service.store(full, content_of(b"x" * 1_000), task.actor)
    files = stored(root)
    too_large = await service.store(over, content_of(b"x" * 1_000, b"y"), task.actor)

    assert fits.state == "ready"
    assert (too_large.state, too_large.failure_code) == ("failed", "too_large")
    assert stored(root) == files
    row = await record(account_db, over)
    assert (row["status"], row["failure_code"], row["artifact_ref"]) == (
        "failed",
        "too_large",
        None,
    )


def _clock(*moments: datetime) -> Clock:
    """Return a clock that tells these moments one after the other, then the last for good."""
    left = list(moments)
    return lambda: left.pop(0) if len(left) > 1 else left[0]


async def test_a_file_stored_after_the_hour_is_not_ready(
    audit_db: AsyncSession, root: Path
) -> None:
    """Scenario: 逾時之後才存好."""
    task = await export_task(audit_db)
    asked = utc_now() - HOUR
    export_id = await add_export(audit_db, task, at=asked)
    before = await record(audit_db, export_id)
    clock = _clock(asked + HOUR - timedelta(microseconds=1), asked + HOUR)

    result = await TaskExportService(audit_db, ExportFileStore(root), clock=clock).store(
        export_id, content_of(exported_at=asked), task.actor
    )

    assert (result.state, result.failure_code) == ("failed", "overdue")
    assert await record(audit_db, export_id) == before
    assert stored(root) == []
    assert await audits(audit_db) == []


async def test_an_overdue_export_is_failed_for_storing_and_failing(
    account_db: AsyncSession, root: Path
) -> None:
    """Scenario: 逾時還沒清理的都當成失敗 (storing and failing)."""
    task = await export_task(account_db)
    export_id = await add_export(account_db, task, at=utc_now() - HOUR)
    before = await record(account_db, export_id)
    service = TaskExportService(account_db, ExportFileStore(root))

    result = await service.store(export_id, _unread(), task.actor)

    assert (result.state, result.failure_code) == ("failed", "overdue")
    assert await service.fail(export_id, "source_unreadable") is False
    assert await record(account_db, export_id) == before
    assert stored(root) == []


async def test_an_export_that_does_not_exist_is_refused(
    account_db: AsyncSession, root: Path
) -> None:
    """Scenario: 不存在的識別碼 (storing and failing)."""
    task = await export_task(account_db)
    service = TaskExportService(account_db, ExportFileStore(root))

    with pytest.raises(ValueError, match="no such export"):
        await service.store(uuid.uuid4(), _unread(), task.actor)
    with pytest.raises(ValueError, match="no such export"):
        await service.fail(uuid.uuid4(), "source_unreadable")

    assert await exports(account_db) == []
    assert stored(root) == []


async def test_only_who_asked_for_an_export_stores_it(audit_db: AsyncSession, root: Path) -> None:
    """Scenario: 行為人不是當初請求的人."""
    task = await export_task(audit_db)
    service = TaskExportService(audit_db, ExportFileStore(root))
    export_id = await _begun(service, task)
    before = await record(audit_db, export_id)

    for actor in (AuditActor.user(task.other, "user"), AuditActor.system()):
        with pytest.raises(ValueError, match="actor"):
            await service.store(export_id, _unread(), actor)
    assert await record(audit_db, export_id) == before
    assert stored(root) == []
    assert await audits(audit_db) == []

    assert (await service.store(export_id, content_of(), task.actor)).state == "ready"
    assert [entry[:2] for entry in await audits(audit_db)] == [("task_export.created", task.leader)]


@pytest.mark.parametrize("removed", [True, False])
async def test_the_result_tells_whether_the_export_is_revoked(
    audit_db: AsyncSession, root: Path, removed: bool
) -> None:
    """Scenario: 還沒做完就被撤銷 (storing)."""
    task = await export_task(audit_db)
    service = TaskExportService(audit_db, ExportFileStore(root))
    export_id = await _begun(service, task)
    if removed:
        await set_member(audit_db, task, task.leader, "removed")

    result = await service.store(export_id, content_of(), task.actor)

    assert (result.state, result.is_revoked) == ("ready", removed)
    assert (await record(audit_db, export_id))["status"] == "ready"
    assert len(await audits(audit_db)) == 1
