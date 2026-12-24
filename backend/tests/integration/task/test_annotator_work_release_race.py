"""Disabling an annotator while one of their slots is being submitted (spec task-members
"停用與同一個名額的提交同時發生時已提交的名額保留"; submission-tables design D6).

PostgreSQL only: another transaction holds the slot's row lock and has written a submitted
record without committing. The disabling must wait on that lock, and after it is released
see the submission, so the slot keeps its assignee while A's other unsubmitted slot goes
back to unassigned. Without ``lock_held_assignments`` the unassigning ``UPDATE`` still
waits on the row, but its ``NOT EXISTS`` keeps the snapshot taken before the wait and
releases the submitted slot, so this test fails. SQLite has no row locks; its database
write lock serializes the two, so the test is skipped there.
"""

import asyncio
import uuid

import httpx
import pytest
from sqlalchemy import func, insert, select, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
)
from tests.conftest import TEST_DATABASE_URL
from tests.support.annotation_work import WHEN, add_run, add_slot, slot
from tests.support.task_members import add_member, json_request, status_path
from tests.support.task_settings import create_task

pytestmark = [
    pytest.mark.integration,
    pytest.mark.postgres,
    pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"),
]

WAIT_SECONDS = 10.0
"""How long the disabling may take to start waiting on the slot's lock."""


async def _wait_until_blocked_by(engine: AsyncEngine, holder_pid: int) -> None:
    """Return once another backend is waiting on a lock ``holder_pid`` holds; fail on timeout."""
    blocked = text(
        "SELECT count(*) FROM pg_stat_activity "
        "WHERE wait_event_type = 'Lock' AND :holder = ANY(pg_blocking_pids(pid))"
    )
    deadline = asyncio.get_running_loop().time() + WAIT_SECONDS
    async with engine.connect() as probe:
        while True:
            waiting = await probe.scalar(blocked, {"holder": holder_pid})
            await probe.rollback()
            if waiting:
                return
            if asyncio.get_running_loop().time() > deadline:
                pytest.fail("the disabling never waited on the slot's lock")
            await asyncio.sleep(0.05)


async def _submit_without_commit(
    conn: AsyncConnection, task_id: uuid.UUID, run_id: uuid.UUID, slot_id: uuid.UUID, a: uuid.UUID
) -> uuid.UUID:
    """Lock the slot and write a submitted record of it, leaving the transaction open."""
    slot = TaskAnnotationAssignment
    locked = select(slot.dataset_item_id).where(slot.id == slot_id).with_for_update()
    item_id = (await conn.execute(locked)).scalar_one()
    record_id = uuid.uuid4()
    await conn.execute(
        insert(AnnotationRecord).values(
            id=record_id,
            task_id=task_id,
            run_id=run_id,
            assignment_id=slot_id,
            author_membership_id=a,
            answer_payload={"outputs": [{"value": "final"}]},
            version=1,
            status="submitted",
            saved_at=WHEN,
            submitted_at=WHEN,
        )
    )
    await conn.execute(
        insert(AnnotationReviewUnit).values(
            assignment_id=slot_id, task_id=task_id, run_id=run_id, dataset_item_id=item_id
        )
    )
    return record_id


async def test_a_submission_committed_while_disabling_waits_keeps_its_slot(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 停用與同一個名額的提交同時發生時已提交的名額保留."""
    leader, task_id = await create_task(client, account_db)
    a = (await add_member(account_db, task_id, "Ann")).id
    run = await add_run(account_db, task_id)
    contested = await add_slot(account_db, run, a)
    other = await add_slot(account_db, run, a)

    async with migrated_engine.connect() as submitter:
        holder_pid = await submitter.scalar(text("SELECT pg_backend_pid()"))
        assert isinstance(holder_pid, int)
        record_id = await _submit_without_commit(submitter, task_id, run.run_id, contested, a)
        disabling = asyncio.create_task(
            json_request(leader, "PUT", status_path(task_id, a), {"status": "disabled"})
        )
        try:
            await _wait_until_blocked_by(migrated_engine, holder_pid)
        finally:
            await submitter.commit()
        response = await asyncio.wait_for(disabling, WAIT_SECONDS)

    assert response.status_code == 200, response.text
    assert response.json()["data"]["status"] == "disabled"
    assert await slot(account_db, contested) == a
    assert await slot(account_db, other) is None
    await account_db.rollback()
    stored = await account_db.scalar(
        select(func.count())
        .select_from(AnnotationRecord)
        .where(AnnotationRecord.id == record_id, AnnotationRecord.status == "submitted")
    )
    assert stored == 1
