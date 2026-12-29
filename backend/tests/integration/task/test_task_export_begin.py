"""Beginning an export and finding it again (spec task-exports; export-files 5.3)."""

import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.core.permissions import PermissionKey
from app.modules.task.errors import TaskExportConflictError
from app.modules.task.export_files import ExportFileStore
from app.modules.task.export_rules import MAX_SNAPSHOT_BYTES
from app.modules.task.models import TaskExport, TaskExportRun
from app.modules.task.repository import export_is_listed, export_is_visible
from app.modules.task.service import TaskExportService
from tests.support.annotation_work import add_run
from tests.support.task_exports import (
    add_export,
    add_leader,
    export_task,
    exports,
    grant_of,
    private_root,
    record,
    request_of,
    session_of,
    stored,
)

pytestmark = pytest.mark.integration


@pytest.fixture
def files(tmp_path: Path) -> ExportFileStore:
    return ExportFileStore(private_root(tmp_path))


async def test_beginning_records_who_asked_for_what(
    account_db: AsyncSession, migrated_engine: AsyncEngine, files: ExportFileStore
) -> None:
    task = await export_task(account_db)
    second = (await add_run(account_db, task.task_id, closed=True)).run_id
    request = request_of(task, run_ids=(second, task.run_id), is_background=True)
    async with session_of(migrated_engine) as db:
        ticket = await TaskExportService(db, files).begin(grant_of(task), request)

    assert (ticket.created, ticket.state) == (True, "processing")
    row = await record(account_db, ticket.export_id)
    assert (row["task_id"], row["requested_by_user_id"]) == (task.task_id, task.leader)
    assert (row["status"], row["is_background"]) == ("processing", True)
    assert (row["export_format"], row["export_type"], row["scope_type"]) == ("json", "all", "task")
    assert row["artifact_ref"] is row["expires_at"] is row["completed_at"] is None
    covered = await account_db.execute(
        select(TaskExportRun.run_id, TaskExportRun.position).order_by(TaskExportRun.position)
    )
    assert [tuple(line) for line in covered] == [(second, 1), (task.run_id, 2)]


async def test_the_conditions_are_kept_as_they_were_sent(
    account_db: AsyncSession, files: ExportFileStore
) -> None:
    """Scenario: 條件快照原樣保存."""
    task = await export_task(account_db)
    snapshot = {"zeta": 1.0, "alpha": {"y": "文字", "b": [2, 1.5, None, True]}, "made_up_output": 3}
    ticket = await TaskExportService(account_db, files).begin(
        grant_of(task), request_of(task, conditions_snapshot=snapshot)
    )

    kept = (await record(account_db, ticket.export_id))["conditions_snapshot"]
    assert repr(kept) == repr(snapshot)


async def test_the_same_export_sent_again_is_the_same_record(
    account_db: AsyncSession, files: ExportFileStore
) -> None:
    """Scenarios: 同一次匯出重送得到同一筆, 重送時改成背景處理."""
    task = await export_task(account_db)
    service = TaskExportService(account_db, files)
    key = uuid.uuid4()
    first = await service.begin(grant_of(task), request_of(task, idempotency_key=key))
    again = await service.begin(grant_of(task), request_of(task, idempotency_key=key))
    later = await service.begin(
        grant_of(task), request_of(task, idempotency_key=key, is_background=True)
    )

    assert first.created
    for ticket in (again, later):
        assert (ticket.export_id, ticket.created) == (first.export_id, False)
        assert ticket.state == "processing"
    assert await exports(account_db) == [first.export_id]
    assert (await record(account_db, first.export_id))["is_background"] is False


@pytest.mark.parametrize(
    "changes",
    [
        {"export_format": "json-min"},
        {"conditions_snapshot": {"zeta": 2}},
        {"export_type": "filtered"},
        {"scope_type": "annotators"},
        {"run_ids": "turned"},
    ],
)
async def test_a_used_key_with_other_content_is_a_conflict(
    account_db: AsyncSession, files: ExportFileStore, changes: dict[str, Any]
) -> None:
    """Scenario: 重試鍵相同但內容不同."""
    task = await export_task(account_db)
    second = (await add_run(account_db, task.task_id, closed=True)).run_id
    if changes == {"run_ids": "turned"}:
        changes = {"run_ids": (second, task.run_id)}
    service = TaskExportService(account_db, files)
    request = request_of(task, run_ids=(task.run_id, second))
    first = await service.begin(grant_of(task), request)
    before = await record(account_db, first.export_id)

    with pytest.raises(TaskExportConflictError) as refused:
        await service.begin(
            grant_of(task),
            request_of(
                task,
                **(
                    {"idempotency_key": request.idempotency_key, "run_ids": request.run_ids}
                    | changes
                ),
            ),
        )

    assert (refused.value.status_code, refused.value.code) == (409, "TASK_EXPORT_CONFLICT")
    assert await record(account_db, first.export_id) == before
    assert await exports(account_db) == [first.export_id]


async def test_a_failed_export_keeps_its_key(
    account_db: AsyncSession, files: ExportFileStore
) -> None:
    """Scenario: 失敗之後用同一個重試鍵."""
    task = await export_task(account_db)
    service = TaskExportService(account_db, files)
    request = request_of(task)
    first = await service.begin(grant_of(task), request)
    await service.fail(first.export_id, "source_unreadable")

    again = await service.begin(grant_of(task), request)
    new = await service.begin(grant_of(task), request_of(task))

    assert (again.export_id, again.created, again.state) == (first.export_id, False, "failed")
    assert (new.created, new.state) == (True, "processing")


async def test_an_overdue_export_is_failed_before_the_clean_up_ran(
    account_db: AsyncSession, files: ExportFileStore
) -> None:
    """Scenario: 逾時還沒清理的都當成失敗 (the first of four)."""
    task = await export_task(account_db)
    start = utc_now()
    request = request_of(task)
    first = await TaskExportService(account_db, files, clock=lambda: start).begin(
        grant_of(task), request
    )
    before = await record(account_db, first.export_id)

    hour = start + timedelta(hours=1)
    again = await TaskExportService(account_db, files, clock=lambda: hour).begin(
        grant_of(task), request
    )

    assert (again.export_id, again.created, again.state) == (first.export_id, False, "failed")
    assert await record(account_db, first.export_id) == before


async def test_the_key_belongs_to_one_person_in_one_task(
    account_db: AsyncSession, files: ExportFileStore
) -> None:
    """Scenario: 別人或別的任務用同一個重試鍵."""
    task, elsewhere = await export_task(account_db), await export_task(account_db, "two")
    service = TaskExportService(account_db, files)
    key = uuid.uuid4()
    request = request_of(task, idempotency_key=key)
    tickets = [
        await service.begin(grant_of(task), request),
        await service.begin(grant_of(task, user_id=task.other), request),
        await service.begin(grant_of(elsewhere), request_of(elsewhere, idempotency_key=key)),
    ]

    assert all(ticket.created for ticket in tickets)
    assert len({ticket.export_id for ticket in tickets}) == 3


async def test_another_permission_begins_nothing(
    account_db: AsyncSession, tmp_path: Path, files: ExportFileStore
) -> None:
    """Scenario: 拿別的權限開始匯出."""
    task = await export_task(account_db)

    with pytest.raises(ValueError, match="permission"):
        await TaskExportService(account_db, files).begin(
            grant_of(task, key=PermissionKey.TASK_DETAIL_VIEW), request_of(task)
        )

    assert await exports(account_db) == []
    assert stored(private_root(tmp_path)) == []


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("export_format", "csv"),
        ("export_type", "some"),
        ("scope_type", "all"),
        ("conditions_snapshot", {"CANARY": "x" * MAX_SNAPSHOT_BYTES}),
        ("run_ids", ()),
        ("run_ids", "twice"),
        ("run_ids", "of another task"),
    ],
)
async def test_a_request_against_the_rules_writes_nothing(
    account_db: AsyncSession, files: ExportFileStore, field: str, value: object
) -> None:
    """Scenario: 開始時的資料不合規則."""
    task = await export_task(account_db)
    if value == "twice":
        value = (task.run_id, task.run_id)
    elif value == "of another task":
        value = (task.run_id, (await export_task(account_db, "two")).run_id)

    with pytest.raises(ValueError, match=field) as refused:
        await TaskExportService(account_db, files).begin(
            grant_of(task), request_of(task, **{field: value})
        )

    assert str(refused.value) == f"invalid export request: {field}"
    assert refused.value.__suppress_context__ or refused.value.__context__ is None
    assert await exports(account_db) == []


async def _those(db: AsyncSession, condition: Any) -> set[uuid.UUID]:
    found = set(await db.scalars(select(TaskExport.id).where(condition)))
    await db.rollback()
    return found


async def test_the_list_shows_what_is_ready_or_runs_in_the_background(
    account_db: AsyncSession, files: ExportFileStore
) -> None:
    """Scenario: 哪些匯出要列出來."""
    task = await export_task(account_db)
    now = utc_now()
    old = now - timedelta(days=400)
    listed = set()
    for background in (False, True):
        ready = await add_export(account_db, task, files, is_background=background)
        processing = await add_export(account_db, task, is_background=background)
        failed = await add_export(
            account_db, task, failure_code="too_large", is_background=background
        )
        await add_export(account_db, task, files, is_background=background, at=old)
        listed |= {ready, processing, failed} if background else {ready}

    assert await _those(account_db, export_is_listed(now)) == listed


async def test_a_record_is_visible_for_a_year_and_never_again(
    account_db: AsyncSession, files: ExportFileStore
) -> None:
    """Scenarios: 一年的界線, 今天是閏日, 沒有匯出時間的記錄 (the shared condition)."""
    task = await export_task(account_db)
    exported = datetime(2027, 2, 28, 10, 0, tzinfo=UTC)
    ready = await add_export(account_db, task, files, at=exported)
    failed = await add_export(account_db, task, failure_code="too_large", at=exported)

    for moment, visible in (
        (datetime(2028, 2, 28, 9, 59, 59, tzinfo=UTC), True),
        (datetime(2028, 2, 28, 10, 0, tzinfo=UTC), False),
        (datetime(2028, 2, 29, 0, 0, tzinfo=UTC), False),
        (datetime(2028, 2, 29, 9, 59, 59, tzinfo=UTC), False),
        (datetime(2028, 2, 29, 10, 0, tzinfo=UTC), False),
    ):
        expected = {ready, failed} if visible else set()
        assert await _those(account_db, export_is_visible(moment)) == expected, moment


async def test_what_was_made_the_day_after_is_visible_all_of_29_february(
    account_db: AsyncSession, files: ExportFileStore
) -> None:
    """Scenario: 閏日隔天才滿一年 (the shared condition)."""
    task = await export_task(account_db)
    ready = await add_export(account_db, task, files, at=datetime(2027, 3, 1, tzinfo=UTC))
    last = datetime(2028, 2, 29, 23, 59, 59, tzinfo=UTC)

    assert await _those(account_db, export_is_visible(last)) == {ready}
    after = export_is_visible(last + timedelta(seconds=1))
    assert await _those(account_db, after) == set()


async def test_a_leader_added_later_begins_an_export_of_his_own(
    account_db: AsyncSession, files: ExportFileStore
) -> None:
    task = await export_task(account_db)
    new = await add_leader(account_db, task.task_id, "third@example.com")

    ticket = await TaskExportService(account_db, files).begin(
        grant_of(task, user_id=new), request_of(task)
    )

    assert (await record(account_db, ticket.export_id))["requested_by_user_id"] == new
