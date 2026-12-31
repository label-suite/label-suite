"""The state of a slot as one SQL expression (annotation-list-shell system-design §名額狀態).

The rows are written the way publishing, saving, submitting and excluding leave them. The
expected states follow spec 03-03 §未指派的標記作業 第 11 條.
"""

import itertools
import uuid
from collections import Counter
from typing import get_args

import httpx
import pytest
from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import AnnotationRecord, TaskAnnotationAssignment
from app.modules.task.repository import RunProgressRepository, SlotCounts
from app.modules.task.repository.slot_states import (
    SLOT_STATE,
    SlotState,
    join_slot_state,
    slot_state,
)
from app.modules.task.work_states import AnnotationRecordStatus
from tests.support.annotation_work import WHEN, add_record
from tests.support.closing import RunningTask, add_running_task, exclude
from tests.support.leak_scan import sent_statements

pytestmark = pytest.mark.integration

RECORDS: tuple[AnnotationRecordStatus | None, ...] = (None, "saved", "submitted", "abandoned")
CASES = tuple(itertools.product((True, False), RECORDS, (False, True)))
"""Every combination of held, record and excluded; the held slots stand first."""


def _expected(held: bool, record: str | None, excluded: bool) -> SlotState:
    """The state by the spec's order, written out apart from the SQL."""
    if excluded:
        return "excluded"
    if record == "submitted":
        return "submitted"
    if not held:
        return "unassigned"
    return "draft" if record == "saved" else "pending"


async def _every_slot(client: httpx.AsyncClient, db: AsyncSession) -> RunningTask:
    """Write one slot per case, in the order of ``CASES``."""
    half = len(CASES) // 2
    task = await add_running_task(client, db, held=half, unassigned=half)
    for position, (_, record, excluded) in enumerate(CASES):
        if record is not None:
            author = task.ready.annotators[position % len(task.ready.annotators)]
            await add_record(db, task.work, task.slots[position], author, record)
        if excluded:
            await exclude(db, task, position)
    return task


def _states_of(run_id: uuid.UUID) -> Select[str]:
    return join_slot_state(
        select(slot_state())
        .select_from(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.task_run_id == run_id)
    )


async def test_each_combination_has_one_state(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task = await _every_slot(client, account_db)

    rows = await account_db.execute(
        join_slot_state(
            select(TaskAnnotationAssignment.id, slot_state(), AnnotationRecord.submitted_at)
            .select_from(TaskAnnotationAssignment)
            .where(TaskAnnotationAssignment.task_run_id == task.work.run_id)
        )
    )

    found = {slot_id: (state, submitted_at) for slot_id, state, submitted_at in rows}
    assert [found[slot][0] for slot in task.slots] == [_expected(*case) for case in CASES]
    assert {state for state, _ in found.values()} == set(get_args(SlotState.__value__))
    submitted = {
        slot for slot, case in zip(task.slots, CASES, strict=True) if case[1] == "submitted"
    }
    assert {slot for slot, (_, at) in found.items() if at == WHEN} == submitted


async def test_the_states_add_up_to_what_the_progress_counts(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    task = await _every_slot(client, account_db)

    with sent_statements(migrated_engine.sync_engine) as sent:
        rows = await account_db.execute(
            join_slot_state(
                select(slot_state(), func.count())
                .select_from(TaskAnnotationAssignment)
                .where(TaskAnnotationAssignment.task_run_id == task.work.run_id)
            ).group_by(SLOT_STATE)
        )
        counts = Counter({state: count for state, count in rows})

    assert counts == Counter(_expected(*case) for case in CASES)
    progress = await RunProgressRepository(account_db).slot_counts(task.id, task.work.run_id)
    assert progress == SlotCounts(
        unassigned=counts["unassigned"],
        unsubmitted=counts["draft"] + counts["pending"],
        submitted=counts["submitted"],
    )
    [statement] = sent
    assert "answer_payload" not in statement
    # Without statistics PostgreSQL would search the whole task's records for every slot: a run
    # of 200,000 took over a minute right after it was published.
    assert "annotation_record.task_id" not in statement


async def test_another_task_changes_nothing_and_a_run_without_slots_has_no_numbers(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 數出來的和逐筆判斷相同: the exclusions are not of a run by themselves, so those of
    others are read as well; a run nobody has a slot in has nothing that could be counted."""
    task, other = [await _every_slot(client, account_db) for _ in range(2)]
    empty = await add_running_task(client, account_db)
    progress = RunProgressRepository(account_db)
    expected = Counter(_expected(*case) for case in CASES)

    for each in (task, other):
        assert await progress.slot_counts(each.id, each.work.run_id) == SlotCounts(
            unassigned=expected["unassigned"],
            unsubmitted=expected["draft"] + expected["pending"],
            submitted=expected["submitted"],
        )
    assert await progress.slot_counts(empty.id, empty.work.run_id) is None
    # A run is only found with its own task.
    assert await progress.slot_counts(other.id, task.work.run_id) is None


async def test_only_excluded_slots_are_counted_as_none(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task = await add_running_task(client, account_db, held=1)
    await exclude(account_db, task, 0)

    counts = await RunProgressRepository(account_db).slot_counts(task.id, task.work.run_id)

    assert counts == SlotCounts(unassigned=0, unsubmitted=0, submitted=0)


async def test_a_successors_slot_is_judged_by_its_own_record(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """An abandoned draft stays, and the successor's own record is the one that counts."""
    task = await add_running_task(client, account_db, held=1)
    former, successor, _ = task.ready.annotators
    await add_record(account_db, task.work, task.slots[0], former, "abandoned")
    await add_record(account_db, task.work, task.slots[0], successor, "saved")

    states = await account_db.scalars(_states_of(task.work.run_id))

    assert list(states) == ["draft"]
