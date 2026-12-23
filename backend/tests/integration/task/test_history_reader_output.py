"""The order of the history, and what comes with the content (annotation-history D2).

Covers the spec ``annotation-history`` requirements "看不到的事件不留下痕跡", "來源識別與操作者序號
只隨內容提供" and "耗時的狀態分得開", and that content nobody may see never leaves the database.
"""

import uuid
from typing import Any

import pytest
from sqlalchemy import event as sqlalchemy_event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.history_types import (
    HistoryContentRow,
    HistoryItem,
    HistoryTimedRow,
    HistoryWrite,
    WorkTiming,
)
from app.modules.task.service import record_history
from tests.support.history import (
    AT,
    GivenStandings,
    HistoryScene,
    add_event,
    add_person,
    add_scene,
    minutes,
    shown,
    submit_slot,
)
from tests.support.history_reading import CONTENT_FIELDS, fields_of, tell, timeline

pytestmark = pytest.mark.integration


async def _reviewed_by(db: AsyncSession, scene: HistoryScene) -> GivenStandings:
    for slot in scene.slots:
        await submit_slot(db, slot)
    return GivenStandings().give(scene.reviewer, scene.slots[0], reviews=True)


async def test_the_newest_event_comes_first(account_db: AsyncSession) -> None:
    """事件由新到舊: at the same time, the one written last."""
    scene = await add_scene(account_db)
    slot, author = scene.slots[0], scene.annotators[0]
    standings = await _reviewed_by(account_db, scene)
    ids = [
        await add_event(account_db, slot, author, "submitted", f"{number}", at=at)
        for number, at in enumerate((minutes(1), minutes(2), minutes(2)))
    ]

    rows = await timeline(account_db, scene.reviewer, slot, standings, task_id=scene.task_id)

    assert [row.id for row in rows or ()] == ids[::-1]


async def test_the_same_time_on_two_slots_is_always_read_in_one_order(
    account_db: AsyncSession,
) -> None:
    """不同單位同一時間的事件順序固定: by the slot's identifier, so on both databases alike."""
    scene = await add_scene(account_db)
    await _reviewed_by(account_db, scene)
    for slot, author in reversed(list(zip(scene.slots, scene.annotators, strict=True))):
        for number in range(2):
            await add_event(account_db, slot, author, "submitted", f"{number}")

    reads = [
        await timeline(account_db, scene.reviewer, slot, task_id=scene.task_id)
        for slot in (*scene.slots, *scene.slots)
    ]

    assert reads[0] == reads[1] == reads[2] == reads[3]
    order = [row.assignment_id for row in reads[0] or ()]
    assert order == sorted(order)
    assert len(order) == 4


async def test_two_people_of_one_name_have_two_numbers(account_db: AsyncSession) -> None:
    """同名的兩個人分得開: and each keeps his own through all of his events."""
    scene = await add_scene(account_db)
    slot = scene.slots[0]
    standings = await _reviewed_by(account_db, scene)
    twins = [await add_person(account_db, scene.task_id, "reviewer", "陳怡君") for _ in range(2)]
    for number, person in enumerate((*twins, *twins)):
        await add_event(account_db, slot, person, "accepted", f"{number}", at=minutes(number))

    rows = await timeline(account_db, scene.reviewer, slot, standings, task_id=scene.task_id)

    assert [getattr(row, "actor_no", None) for row in rows or ()] == [1, 2, 1, 2]
    assert {row.actor.name for row in rows or ()} == {"陳怡君"}


async def test_one_person_in_two_roles_has_one_number(account_db: AsyncSession) -> None:
    """同一個人用兩個角色仍是同號."""
    scene = await add_scene(account_db)
    slot, reviewer = scene.slots[0], scene.reviewer
    standings = await _reviewed_by(account_db, scene)
    leading = await add_person(
        account_db, scene.task_id, "project_leader", reviewer.name, user_id=reviewer.user_id
    )
    await tell(account_db, slot, reviewer, "modified", 1)
    await tell(account_db, slot, leading, "adjudicated", 2)

    rows = await timeline(account_db, reviewer, slot, standings, task_id=scene.task_id)

    told = [(row.actor.acting_as, getattr(row, "actor_no", None)) for row in rows or ()]
    assert told == [("project_leader", 1), ("reviewer", 1)]


async def test_numbers_only_count_people_whose_content_is_there(
    account_db: AsyncSession,
) -> None:
    """只有事件列時沒有這兩項."""
    scene = await add_scene(account_db, revealed=True)
    slot, author = scene.slots[0], scene.annotators[0]
    await tell(account_db, slot, author, "submitted", 1)
    await submit_slot(account_db, slot)
    await tell(account_db, slot, scene.reviewer, "modified", 2)

    rows = await timeline(account_db, author, slot, task_id=scene.task_id)

    assert rows is not None
    review, own = rows
    assert not fields_of(review) & CONTENT_FIELDS
    assert isinstance(own, HistoryContentRow)
    assert own.actor_no == 1


async def test_the_source_of_an_event_comes_with_its_content(account_db: AsyncSession) -> None:
    scene = await add_scene(account_db)
    slot, vote = scene.slots[0], uuid.uuid4()
    standings = await _reviewed_by(account_db, scene)
    item = HistoryItem(slot, "accepted", "single_label", "", False, None, vote)
    actor = scene.reviewer
    await record_history(
        account_db,
        HistoryWrite(
            scene.task_id,
            actor.membership_id,
            "reviewer",
            None,
            AT,
            WorkTiming.unknown(AT),
            (item,),
        ),
    )
    await account_db.commit()

    rows = await timeline(account_db, actor, slot, standings, task_id=scene.task_id)

    assert [getattr(row, "source_id", None) for row in rows or ()] == [vote]
    assert [(getattr(r, "reason", None), getattr(r, "snapshot", 1)) for r in rows or ()] == [
        ("", None)
    ]


async def test_the_four_combinations_of_times_read_as_three_states(
    account_db: AsyncSession,
) -> None:
    """四種組合讀成三種狀態."""
    scene = await add_scene(account_db)
    slot, author = scene.slots[0], scene.annotators[0]
    standings = await _reviewed_by(account_db, scene)
    started = minutes(17)
    times: list[dict[str, Any]] = [
        {"timing": WorkTiming.measured(started, 60_000)},
        {"timing": WorkTiming.unknown(started)},
        {},
        {"lead_only_ms": 25_000},
    ]
    for number, values in enumerate(times):
        await add_event(
            account_db, slot, author, "submitted", f"{number}", at=minutes(40 - number), **values
        )

    rows = await timeline(account_db, scene.reviewer, slot, standings, task_id=scene.task_id)

    states = [
        (row.timing.state, row.timing.lead_time_ms)
        for row in rows or ()
        if isinstance(row, HistoryTimedRow)
    ]
    assert states == [
        ("measured", 60_000),
        ("unknown", None),
        ("not_recorded", None),
        ("measured", 25_000),
    ]
    assert started.isoformat() not in shown(rows)


async def test_content_he_may_not_see_is_never_asked_for(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """The statement that reads snapshots names only the events whose content he gets."""
    scene = await add_scene(account_db, revealed=True)
    slot, author = scene.slots[0], scene.annotators[0]
    own = await tell(account_db, slot, author, "submitted", 1)
    await submit_slot(account_db, slot)
    review = await tell(account_db, slot, scene.reviewer, "modified", 2)
    other = await tell(account_db, scene.slots[1], scene.annotators[1], "submitted", 3)
    sent: list[tuple[str, str]] = []

    def note(_c: Any, _cur: Any, statement: str, parameters: Any, *_: Any) -> None:
        sent.append((statement, str(parameters).replace("-", "")))

    engine = migrated_engine.sync_engine
    sqlalchemy_event.listen(engine, "before_cursor_execute", note)
    try:
        await timeline(account_db, author, slot, task_id=scene.task_id)
    finally:
        sqlalchemy_event.remove(engine, "before_cursor_execute", note)

    reads = [(s, p) for s, p in sent if "result_snapshot" in s or "reason" in s]
    assert len(reads) == 1
    assert own.id.hex in reads[0][1]
    assert [e.id for e in (review, other) if e.id.hex in reads[0][1]] == []
    assert [s for s, _ in sent if "answer_payload" in s or "dataset_item_private" in s] == []
