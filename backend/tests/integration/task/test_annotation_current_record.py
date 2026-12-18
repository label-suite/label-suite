"""An annotator reads only their own current answer (spec task-members; design D8; Q8).

``current_record`` is the one way an annotator reads a slot's answer: it returns the
record only to the slot's current assignee who wrote it, and never an abandoned record,
so neither a successor nor the predecessor sees an abandoned draft (Hard Rule 6). The
work is written straight to the database (design D10).
"""

import dataclasses
import uuid

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskAnnotationAssignment
from app.modules.task.repository import AnnotationRecordRow
from app.modules.task.service.annotation_work import current_record
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.annotation_work import (
    WHEN,
    WorkRun,
    add_record,
    add_run,
    add_slot,
    record,
)
from tests.support.task_members import add_member, json_request, status_path
from tests.support.task_settings import create_task

pytestmark = pytest.mark.integration


async def _two_annotators(db: AsyncSession) -> tuple[uuid.UUID, uuid.UUID, uuid.UUID]:
    leader = await add_user(db, email="leader@example.com", plain=None)
    task = await add_task(db, created_by=leader.id)
    first = await add_user(db, email="ann@example.com", plain=None)
    second = await add_user(db, email="bob@example.com", plain=None)
    a = await add_membership(db, task_id=task.id, user_id=first.id)
    b = await add_membership(db, task_id=task.id, user_id=second.id)
    return task.id, a.id, b.id


async def _read(
    db: AsyncSession, run: WorkRun, slot_id: uuid.UUID, membership_id: uuid.UUID
) -> AnnotationRecordRow | None:
    await db.rollback()
    return await current_record(db, run.task_id, run.run_id, slot_id, membership_id)


async def test_an_annotator_reads_only_the_answer_of_a_slot_assigned_to_them(
    account_db: AsyncSession,
) -> None:
    """Scenario: 標記員讀目前作答只回他本人受派的那一份."""
    task_id, a, b = await _two_annotators(account_db)
    run = await add_run(account_db, task_id)
    slot_id = await add_slot(account_db, run, a)
    record_id = await add_record(account_db, run, slot_id, a, answer="ann's draft")

    by_b = await _read(account_db, run, slot_id, b)
    by_a = await _read(account_db, run, slot_id, a)

    assert by_b is None
    assert by_a == AnnotationRecordRow(
        id=record_id,
        author_membership_id=a,
        status="saved",
        answer_payload={"outputs": [{"value": "ann's draft"}]},
        version=1,
        saved_at=WHEN,
        submitted_at=None,
    )
    assert "note" not in {field.name for field in dataclasses.fields(AnnotationRecordRow)}


async def test_an_abandoned_record_is_returned_to_nobody(account_db: AsyncSession) -> None:
    task_id, a, b = await _two_annotators(account_db)
    run = await add_run(account_db, task_id)
    slot_id = await add_slot(account_db, run, a)
    await add_record(account_db, run, slot_id, a, "abandoned")

    assert await _read(account_db, run, slot_id, a) is None
    assert await _read(account_db, run, slot_id, b) is None


async def test_a_record_of_another_slot_or_run_is_not_returned(account_db: AsyncSession) -> None:
    task_id, a, _ = await _two_annotators(account_db)
    run = await add_run(account_db, task_id)
    slot_id = await add_slot(account_db, run, a)
    other_slot = await add_slot(account_db, run, a)
    await add_record(account_db, run, other_slot, a)

    assert await _read(account_db, run, slot_id, a) is None
    assert await current_record(account_db, task_id, uuid.uuid4(), other_slot, a) is None


async def test_a_successor_never_sees_the_predecessors_draft(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S180] Scenario: 接手的人看不到前任的草稿."""
    leader, task_id = await create_task(client, account_db)
    a = (await add_member(account_db, task_id, "Ann")).id
    b = (await add_member(account_db, task_id, "Bob")).id
    run = await add_run(account_db, task_id)
    slot_id = await add_slot(account_db, run, a)
    predecessor = await add_record(account_db, run, slot_id, a, answer="ann's answer")
    disabled = await json_request(leader, "PUT", status_path(task_id, a), {"status": "disabled"})
    assert disabled.status_code == 200, disabled.text
    abandoned = await record(account_db, predecessor)
    await account_db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id == slot_id)
        .values(assignee_membership_id=b)
    )
    await account_db.commit()

    by_b_before = await _read(account_db, run, slot_id, b)
    by_a = await _read(account_db, run, slot_id, a)
    successor = await add_record(account_db, run, slot_id, b, answer="bob's answer")
    by_b_after = await _read(account_db, run, slot_id, b)

    assert by_b_before is None
    assert by_a is None
    assert (abandoned.status, abandoned.author_membership_id) == ("abandoned", a)
    assert await record(account_db, predecessor) == abandoned
    assert (await record(account_db, successor)).author_membership_id == b
    assert by_b_after is not None
    assert (by_b_after.id, by_b_after.author_membership_id) == (successor, b)
    assert by_b_after.answer_payload == {"outputs": [{"value": "bob's answer"}]}
    assert "ann's answer" not in repr(by_b_after)
