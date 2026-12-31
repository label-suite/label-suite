"""What a page of the history costs when there is a lot of it (annotation-history D3).

Covers the spec ``annotation-history`` scenario "清單一頁的最後動作用固定次數的查詢": counted and
planned, never timed, so a busy machine changes nothing. PostgreSQL is asked twice, because a
run that was just published has no statistics yet and that is when #773 met a bad plan.
"""

import uuid
from collections.abc import Sequence
from typing import Any

import pytest
from sqlalchemy import event as sqlalchemy_event
from sqlalchemy import insert, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    TaskAnnotationAssignment,
)
from tests.factories.accounts import add_user
from tests.support.annotation_volume import LargeTask, add_large_run, add_large_task
from tests.support.history import AT, GivenStandings, Person, add_person
from tests.support.history_reading import activity, timeline
from tests.support.large_records import add_large_records

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

ITEMS = 5_000
EVENTS = 6
"""Enough that reading a page of 100 slots through the index is cheaper than reading all: of a
small table PostgreSQL rightly reads everything."""
UNIQUE_KEY = "uq_annotation_history_event_run_assignment_event_no"
HISTORY = "annotation_history_event"


async def _much_history(db: AsyncSession) -> tuple[LargeTask, Person]:
    """Write a run of two slots an item, every slot with several events, and a reviewer."""
    users = [(await add_user(db, email=f"volume-{n}@example.com", plain=None)).id for n in range(2)]
    task = await add_large_task(db, users[0], items=ITEMS)
    run_id = await add_large_run(db, task, per_item=2, others=users[1:], records=False)
    await add_large_records(db, run_id, history=False)
    slots = (
        await db.execute(
            select(
                TaskAnnotationAssignment.id, TaskAnnotationAssignment.assignee_membership_id
            ).where(TaskAnnotationAssignment.task_run_id == run_id)
        )
    ).all()
    rows = [
        {
            "id": uuid.uuid4(),
            "task_id": task.task_id,
            "run_id": run_id,
            "assignment_id": slot,
            "event_no": number,
            "actor_membership_id": holder,
            "actor_task_role": "annotator",
            "action": "draft_saved",
            "reason": "",
            "occurred_at": AT,
        }
        for slot, holder in slots
        for number in range(1, EVENTS + 1)
    ]
    for start in range(0, len(rows), 5_000):
        await db.execute(insert(AnnotationHistoryEvent), rows[start : start + 5_000])
    await db.commit()
    return task, await add_person(db, task.task_id, "reviewer")


async def _submitted_slots(db: AsyncSession, task: LargeTask) -> list[uuid.UUID]:
    """Return submitted slots of different items, as a page of the list has them."""
    found = await db.scalars(
        select(AnnotationRecord.assignment_id)
        .where(
            AnnotationRecord.author_membership_id == task.member_id,
            AnnotationRecord.status == "submitted",
        )
        .order_by(AnnotationRecord.assignment_id)
    )
    return list(found)


class _Sent:
    """The statements a read sent, with what they were given."""

    def __init__(self, engine: AsyncEngine) -> None:
        self.statements: list[tuple[str, Any]] = []
        self._engine = engine.sync_engine

    def _note(self, _c: Any, _cur: Any, statement: str, parameters: Any, *_: Any) -> None:
        self.statements.append((statement, parameters))

    def __enter__(self) -> "_Sent":
        sqlalchemy_event.listen(self._engine, "before_cursor_execute", self._note)
        return self

    def __exit__(self, *_: object) -> None:
        sqlalchemy_event.remove(self._engine, "before_cursor_execute", self._note)


async def _plan(engine: AsyncEngine, statement: str, parameters: Any) -> str:
    """Return the plan of a statement as it was sent."""
    lite = engine.dialect.name == "sqlite"
    explain = "EXPLAIN QUERY PLAN " if lite else "EXPLAIN "
    async with engine.connect() as conn:
        rows = await conn.exec_driver_sql(explain + statement, parameters)
        return "\n".join(str(row[-1]) for row in rows)


LARGE = (HISTORY, "annotation_record")
"""The tables a page is joined to. The slots are found by their own identifiers, and of this
many PostgreSQL still reads all rather than look up a hundred."""


async def _assert_bounded(engine: AsyncEngine, sent: Sequence[tuple[str, Any]]) -> None:
    """Assert that no statement reads a large table through, and how it finds the events."""
    for statement, parameters in sent:
        plan = await _plan(engine, statement, parameters)
        for table in LARGE:
            assert f"Seq Scan on {table}" not in plan, plan
            assert f"SCAN {table}" not in plan, plan
        if f"FROM {HISTORY}" in statement:
            by_slot = UNIQUE_KEY in plan or "(run_id=? AND assignment_id=?)" in plan
            by_event = f"pk_{HISTORY}" in plan or "(id=?)" in plan
            assert by_slot or by_event, plan
            assert f"{HISTORY}.task_id" not in statement


async def test_a_page_costs_the_same_whatever_its_size(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """清單一頁的最後動作用固定次數的查詢."""
    task, reviewer = await _much_history(account_db)
    slots = await _submitted_slots(account_db, task)
    assert len(slots) >= 100
    standings = GivenStandings()
    for slot in slots:
        standings.give(reviewer, slot, reviews=True)

    async def read(count: int) -> list[tuple[str, Any]]:
        with _Sent(migrated_engine) as sent:
            page = await activity(
                account_db, reviewer, slots[:count], standings, task_id=task.task_id
            )
        assert len(page) == count
        return sent.statements

    async def check() -> None:
        few, many = await read(20), await read(100)
        assert len(few) == len(many) == 3
        await _assert_bounded(migrated_engine, few)
        await _assert_bounded(migrated_engine, many)
        with _Sent(migrated_engine) as sent:
            rows = await timeline(account_db, reviewer, slots[0], standings, task_id=task.task_id)
        assert len(rows or ()) == EVENTS
        await _assert_bounded(migrated_engine, sent.statements)

    await check()
    async with migrated_engine.begin() as conn:
        await conn.execute(text("ANALYZE"))
    await check()
