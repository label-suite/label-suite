"""Moving a task to its next status (trial-rounds system-design §狀態紀錄; spec
task-publication "每次發布寫恰好一筆狀態紀錄").

``StatusChangeWriter.move`` changes the status and adds exactly one record in the caller's
transaction: neither is there without the other, and neither before the caller commits.
"""

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEvent
from app.modules.task.service.status_changes import (
    StatusChange,
    StatusChangeWriter,
    TaskStatusMovedError,
)
from tests.factories.tasks import add_task
from tests.support.task_list import add_creator, stored_task
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 22, 3, 20, tzinfo=UTC)


async def _records(db: AsyncSession) -> list[AuditEvent]:
    await db.commit()
    return list(await db.scalars(select(AuditEvent).order_by(AuditEvent.id)))


async def _task(db: AsyncSession) -> tuple[uuid.UUID, uuid.UUID, uuid.UUID]:
    """Return a draft, its creator and a cycle it points at."""
    creator = await add_creator(db)
    task = await add_task(db, created_by=creator)
    row = await add_trial_round(db, task.id)
    return task.id, creator, row.cycle_id


def _change(cycle_id: uuid.UUID, **values: Any) -> StatusChange:
    known: dict[str, Any] = {
        "before": "draft",
        "after": "dry_run_in_progress",
        "reason_code": "dry_run_published",
        "cycle_id": cycle_id,
    }
    return StatusChange(**(known | values))


async def test_a_move_writes_the_status_the_cycle_and_one_record(audit_db: AsyncSession) -> None:
    task_id, creator, cycle_id = await _task(audit_db)
    writer = StatusChangeWriter(audit_db)

    await writer.move(task_id, _change(cycle_id), AuditActor.user(creator, "user"), NOW)
    await audit_db.commit()

    task = await stored_task(audit_db, task_id)
    assert (task.status, task.current_run_cycle_id, task.updated_at) == (
        "dry_run_in_progress",
        cycle_id,
        NOW,
    )
    (record,) = await _records(audit_db)
    assert (record.action, record.target_type, record.target_id) == (
        "task.status_changed",
        "task",
        str(task_id),
    )
    assert (record.task_id, record.actor_user_id, record.occurred_at) == (task_id, creator, NOW)
    assert record.pii_values is None
    assert record.payload_summary == {
        "changes": {"status": {"from": "draft", "to": "dry_run_in_progress"}},
        "details": {"reason_code": "dry_run_published"},
    }


async def test_a_rollback_leaves_neither_the_status_nor_the_record(audit_db: AsyncSession) -> None:
    task_id, creator, cycle_id = await _task(audit_db)

    await StatusChangeWriter(audit_db).move(
        task_id, _change(cycle_id), AuditActor.user(creator, "user"), NOW
    )
    await audit_db.rollback()

    assert (await stored_task(audit_db, task_id)).status == "draft"
    assert await _records(audit_db) == []


async def test_a_task_that_already_moved_is_left_alone(audit_db: AsyncSession) -> None:
    task_id, creator, cycle_id = await _task(audit_db)
    change = _change(
        cycle_id,
        before="waiting_iaa_confirmation",
        after="official_run_in_progress",
        reason_code="official_run_published",
    )

    with pytest.raises(TaskStatusMovedError):
        await StatusChangeWriter(audit_db).move(
            task_id, change, AuditActor.user(creator, "user"), NOW
        )
    await audit_db.commit()

    assert (await stored_task(audit_db, task_id)).status == "draft"
    assert await _records(audit_db) == []


@pytest.mark.parametrize("values", [{"reason_code": "CANARY-note"}, {"after": "archived"}])
async def test_an_unknown_reason_or_status_is_refused(
    audit_db: AsyncSession, values: dict[str, str]
) -> None:
    task_id, creator, cycle_id = await _task(audit_db)

    with pytest.raises(ValueError) as refused:
        await StatusChangeWriter(audit_db).move(
            task_id, _change(cycle_id, **values), AuditActor.user(creator, "user"), NOW
        )
    await audit_db.rollback()

    assert "CANARY-note" not in str(refused.value)
    assert (await stored_task(audit_db, task_id)).status == "draft"
    assert await _records(audit_db) == []
