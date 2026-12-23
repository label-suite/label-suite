"""What an annotator gets from the history of a slot (annotation-history D1, D2, D11).

Covers the cells A1–A7 of ``system-analysis.md`` §誰看得到什麼 on both databases: each time what he
gets, and that everything else is nowhere in the output. A8, the list, is in
``test_history_activity.py``.
"""

import uuid
from typing import Any

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.history_types import HistoryRow, WorkTiming
from app.modules.task.models import TaskAnnotationAssignment
from tests.support.history import (
    HistoryScene,
    add_event,
    add_person,
    add_scene,
    minutes,
    shown,
    submit_slot,
)
from tests.support.history_reading import (
    CONTENT_FIELDS,
    TIME_FIELDS,
    Told,
    assert_levels,
    assert_nothing_of,
    fields_of,
    only,
    tell,
    timeline,
)
from tests.support.random_text import without_random

pytestmark = pytest.mark.integration

STAGES: dict[str, dict[str, Any]] = {
    "running": {},
    "revealed": {"revealed": True},
    "official": {"run_type": "official_run"},
}
by_stage = pytest.mark.parametrize("stage", list(STAGES))
once_open = pytest.mark.parametrize("stage", ["revealed", "official"])


async def _hand_over(db: AsyncSession, slot: uuid.UUID, holder: uuid.UUID | None) -> None:
    await db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id == slot)
        .values(assignee_membership_id=holder)
    )
    await db.commit()


async def _reviewed(db: AsyncSession, scene: HistoryScene) -> tuple[Told, tuple[Told, ...]]:
    """Let the first annotator submit and every other part act on his slot."""
    slot = scene.slots[0]
    own = await tell(db, slot, scene.annotators[0], "submitted", 1)
    await submit_slot(db, slot)
    others = (
        await tell(db, slot, scene.reviewer, "modified", 2),
        await tell(db, slot, scene.arbiter, "adjudicated", 3),
        await tell(db, slot, scene.leader, "exception_resolved", 4),
        await tell(db, slot, scene.leader, "excluded", 5),
    )
    return own, others


async def test_he_reads_his_own_answer_before_the_round_is_revealed(
    account_db: AsyncSession,
) -> None:
    """標記員讀到自己的快照; 揭露前自己的事件仍在."""
    scene = await add_scene(account_db)
    own, _ = await _reviewed(account_db, scene)
    annotator = scene.annotators[0]

    rows = await timeline(account_db, annotator, scene.slots[0], task_id=scene.task_id)

    assert_levels(rows, content=[own])
    row = only(rows, own)
    assert (row.actor.acting_as, row.actor.name) == ("annotator", annotator.name)
    assert (row.action, row.occurred_at) == ("submitted", own.at)


async def test_before_the_round_is_revealed_nobody_else_is_there(
    account_db: AsyncSession,
) -> None:
    """回合還沒揭露時標記員只看得到自己的事件."""
    scene = await add_scene(account_db)
    _, others = await _reviewed(account_db, scene)

    rows = await timeline(account_db, scene.annotators[0], scene.slots[0], task_id=scene.task_id)

    assert_nothing_of(rows, *others)
    text = shown(rows)
    for person in (scene.reviewer, scene.arbiter, scene.leader):
        assert person.name not in text


@once_open
async def test_afterwards_he_sees_what_other_roles_did_and_not_how(
    account_db: AsyncSession, stage: str
) -> None:
    """揭露後看得到審核員做了什麼動作; 別的角色的內容與耗時不在標記員的輸出裡."""
    scene = await add_scene(account_db, **STAGES[stage])
    own, others = await _reviewed(account_db, scene)

    rows = await timeline(account_db, scene.annotators[0], scene.slots[0], task_id=scene.task_id)

    assert_levels(rows, content=[own], row=others)
    actors = [(row.actor.acting_as, row.actor.name) for row in rows or ()]
    assert actors == [
        ("project_leader", scene.leader.name),
        ("project_leader", scene.leader.name),
        ("arbiter", scene.arbiter.name),
        ("reviewer", scene.reviewer.name),
        ("annotator", scene.annotators[0].name),
    ]
    for event in others:
        assert not fields_of(only(rows, event)) & (CONTENT_FIELDS | TIME_FIELDS)


@by_stage
async def test_nothing_tells_him_about_time(account_db: AsyncSession, stage: str) -> None:
    """標記員的輸出裡沒有耗時."""
    scene = await add_scene(account_db, **STAGES[stage])
    slot, author = scene.slots[0], scene.annotators[0]
    started = minutes(31)
    timings = (WorkTiming.measured(started, 4321), WorkTiming.unknown(started), None)
    for number, timing in enumerate(timings):
        await add_event(
            account_db, slot, author, "submitted", f"{number}", at=minutes(40), timing=timing
        )

    rows = await timeline(account_db, author, slot, task_id=scene.task_id)

    assert rows is not None
    assert len({frozenset(fields_of(row)) for row in rows}) == 1
    assert len(rows) == 3
    text = shown(rows)
    assert not TIME_FIELDS & fields_of(rows[0])
    assert [w for w in (started.isoformat(), "lead_time", "timing") if w in text] == []
    assert "4321" not in without_random(text)


@by_stage
async def test_whoever_takes_over_starts_with_his_own_event(
    account_db: AsyncSession, stage: str
) -> None:
    """接手的人讀到自己的事件; 別的標記員整筆不在輸出裡."""
    scene = await add_scene(account_db, **STAGES[stage])
    before, third = scene.annotators
    slot, others = scene.slots
    heir = await add_person(account_db, scene.task_id, "annotator")
    of_before = await tell(account_db, slot, before, "draft_saved", 1)
    await _hand_over(account_db, slot, heir.membership_id)
    own = await tell(account_db, slot, heir, "draft_saved", 2)
    of_third = await tell(account_db, others, third, "submitted", 3)
    await submit_slot(account_db, others)

    rows = await timeline(account_db, heir, slot, task_id=scene.task_id)

    assert_levels(rows, content=[own])
    assert_nothing_of(rows, of_before, of_third)
    text = shown(rows)
    assert before.name not in text
    assert third.name not in text
    assert "event_no" not in text


async def test_a_slot_that_was_taken_from_him_is_like_one_that_does_not_exist(
    account_db: AsyncSession,
) -> None:
    """改派之後前任什麼都讀不到; 目前指派給他時讀得到."""
    scene = await add_scene(account_db, revealed=True)
    slot, (author, other) = scene.slots[0], scene.annotators
    await tell(account_db, slot, author, "draft_saved", 1)

    async def reads(person: Any, which: uuid.UUID) -> tuple[HistoryRow, ...] | None:
        return await timeline(account_db, person, which, task_id=scene.task_id)

    assert len(await reads(author, slot) or ()) == 1
    missing = await reads(author, uuid.uuid4())
    for holder in (other.membership_id, None):
        await _hand_over(account_db, slot, holder)
        assert await reads(author, slot) == missing == ()
    assert await reads(other, slot) == ()


async def test_events_left_out_leave_no_gap(account_db: AsyncSession) -> None:
    """拿掉幾筆看不出來: two slots alike but for three events he may not see."""
    quiet = await add_scene(account_db)
    busy = await add_scene(account_db, people=quiet)
    author = quiet.annotators[0]
    for number in range(3):
        await add_event(
            account_db, busy.slots[0], busy.reviewer, "accepted", f"{number}", at=minutes(1)
        )
    outputs = []
    for scene in (quiet, busy):
        slot = scene.slots[0]
        event_id = await add_event(account_db, slot, author, "submitted", "own", at=minutes(2))
        text = shown(await timeline(account_db, author, slot, task_id=scene.task_id))
        outputs.append(text.replace(str(event_id), "event").replace(str(slot), "slot"))

    assert outputs[0] == outputs[1]
    assert '"event_no"' not in outputs[0]
