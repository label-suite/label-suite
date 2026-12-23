"""The last action and the total time in a list (annotation-history D11, D12).

Covers the spec ``annotation-history`` requirements "標記員的清單只算自己的動作",
"最後動作只取檢視者看得到的事件", "累計耗時只給單位自己的審核員" and the limit of
"一頁單位的讀取成本不隨筆數增加". The number of statements and the query plans are in
``test_history_activity_volume.py``.
"""

import uuid
from dataclasses import dataclass, replace

import pytest
from sqlalchemy import event as sqlalchemy_event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.history_types import TimedUnitActivity, TotalTime, WorkTiming
from app.modules.task.service import MAX_ACTIVITY_UNITS
from tests.support.history import (
    AT,
    GivenStandings,
    HistoryScene,
    Person,
    add_event,
    add_person,
    add_scene,
    minutes,
    shown,
    submit_slot,
)
from tests.support.history_reading import (
    TIME_FIELDS,
    activity,
    assert_nothing_of,
    fields_of,
    tell,
    timeline,
)
from tests.support.random_text import without_random

pytestmark = pytest.mark.integration


@pytest.mark.parametrize("stage", ["revealed", "official_run"])
async def test_an_annotators_list_only_knows_his_own_actions(
    account_db: AsyncSession, stage: str
) -> None:
    """揭露後與正式標記的清單仍是自己的已送出; 同一個單位的歷程照樣有審核的事件列."""
    official = stage == "official_run"
    scene = await add_scene(
        account_db, run_type="official_run" if official else "dry_run", revealed=not official
    )
    slot, author = scene.slots[0], scene.annotators[0]
    own = await tell(account_db, slot, author, "submitted", 1)
    await submit_slot(account_db, slot)
    reviewed = await tell(account_db, slot, scene.reviewer, "modified", 2)

    page = await activity(account_db, author, [slot], task_id=scene.task_id)
    rows = await timeline(account_db, author, slot, task_id=scene.task_id)

    assert (page[slot].last_action, page[slot].last_at) == ("submitted", own.at)
    assert_nothing_of(page, reviewed)
    assert scene.reviewer.name not in shown(page)
    assert "modified" not in shown(page)
    assert [(row.id, row.action) for row in rows or ()] == [
        (reviewed.id, "modified"),
        (own.id, "submitted"),
    ]


async def test_an_event_he_may_not_see_does_not_move_the_last_action(
    account_db: AsyncSession,
) -> None:
    """看不到的事件不改變最後活動時間."""
    scene = await add_scene(account_db)
    slot, author = scene.slots[0], scene.annotators[0]
    own = await tell(account_db, slot, author, "submitted", 1)
    await submit_slot(account_db, slot)
    reviewed = await tell(account_db, slot, scene.reviewer, "modified", 2)
    standings = GivenStandings().give(scene.reviewer, slot, reviews=True)

    of_author = await activity(account_db, author, [slot], task_id=scene.task_id)
    of_reviewer = await activity(
        account_db, scene.reviewer, [slot], standings, task_id=scene.task_id
    )

    assert (of_author[slot].last_action, of_author[slot].last_at) == ("submitted", own.at)
    assert (of_reviewer[slot].last_action, of_reviewer[slot].last_at) == (
        "modified",
        reviewed.at,
    )


async def test_submitting_again_moves_the_last_action(account_db: AsyncSession) -> None:
    """改過再送是第二筆已送出: the last action and its time are those of the second one."""
    scene = await add_scene(account_db)
    slot, author = scene.slots[0], scene.annotators[0]
    await tell(account_db, slot, author, "submitted", 1)
    second = await tell(account_db, slot, author, "submitted", 2)
    await submit_slot(account_db, slot)

    page = await activity(account_db, author, [slot], task_id=scene.task_id)

    assert (page[slot].last_action, page[slot].last_at) == ("submitted", second.at)


async def test_the_list_and_the_history_agree_for_every_viewer(
    account_db: AsyncSession,
) -> None:
    """清單與歷程的結論相同: also when what opens a slot is on another one, not on the page."""
    scene = await add_scene(account_db)
    page_slot, elsewhere = scene.slots
    for number, (slot, author) in enumerate(zip(scene.slots, scene.annotators, strict=True)):
        await tell(account_db, slot, author, "draft_saved", number * 3 + 1)
        await tell(account_db, slot, author, "submitted", number * 3 + 2)
        await submit_slot(account_db, slot)
        await tell(account_db, slot, scene.reviewer, "modified", number * 3 + 3)
    third = await add_person(account_db, scene.task_id, "reviewer")
    settled = await add_person(account_db, scene.task_id, "reviewer")
    standings = (
        GivenStandings()
        .give(scene.reviewer, page_slot, reviews=True)
        .give(scene.arbiter, elsewhere, arbitrates=True)
        .give(settled, page_slot, arbitrated=True)
        .give(scene.leader, elsewhere, rules=True)
    )
    viewers = (*scene.annotators, scene.reviewer, scene.arbiter, third, settled, scene.leader)

    for person in viewers:
        rows = await timeline(account_db, person, page_slot, standings, task_id=scene.task_id)
        page = await activity(account_db, person, [page_slot], standings, task_id=scene.task_id)
        newest = next((row for row in rows or () if row.assignment_id == page_slot), None)
        told = page.get(page_slot)
        assert (newest is None) is (told is None)
        if newest is not None and told is not None:
            assert (told.last_action, told.last_at) == (newest.action, newest.occurred_at)
    assert standings.asked != []
    assert all(asked == frozenset(scene.slots) for asked in standings.asked)


async def test_a_slot_he_sees_nothing_of_is_not_in_the_result(
    account_db: AsyncSession,
) -> None:
    """一筆都看不到的單位沒有結果."""
    scene = await add_scene(account_db)
    empty, drafted = scene.slots
    await submit_slot(account_db, empty)
    await tell(account_db, drafted, scene.annotators[1], "draft_saved", 1)
    slots = [empty, drafted, uuid.uuid4()]

    for person in (scene.reviewer, scene.annotators[0], scene.leader):
        assert await activity(account_db, person, slots, task_id=scene.task_id) == {}


@dataclass(frozen=True)
class _Timed:
    """A slot whose events took 145 seconds in all, and everybody who may ask about it."""

    scene: HistoryScene
    slot: uuid.UUID
    author: Person
    standings: GivenStandings

    async def total(self, db: AsyncSession) -> TotalTime:
        page = await activity(
            db, self.scene.reviewer, [self.slot], self.standings, task_id=self.scene.task_id
        )
        found = page[self.slot]
        assert isinstance(found, TimedUnitActivity)
        return found.total


async def _timed(db: AsyncSession) -> _Timed:
    scene = await add_scene(db)
    slot, author = scene.slots[0], scene.annotators[0]
    await submit_slot(db, slot)
    for number, (started, seconds) in enumerate(((1, 30), (1, 80), (2, 40))):
        timing = WorkTiming.measured(minutes(started), seconds * 1000)
        await add_event(
            db, slot, author, "submitted", f"{number}", at=minutes(9 + number), timing=timing
        )
    await add_event(db, slot, author, "submitted", "old", at=AT, lead_only_ms=25_000)
    standings = GivenStandings().give(scene.reviewer, slot, reviews=True)
    return _Timed(scene, slot, author, standings)


async def test_the_total_counts_one_opening_once(account_db: AsyncSession) -> None:
    """累計耗時同一次開啟取最大."""
    case = await _timed(account_db)

    assert await case.total(account_db) == TotalTime("measured", 145_000)


async def test_one_unknown_time_makes_the_total_unknown(account_db: AsyncSession) -> None:
    """有一筆未知時整個是未知."""
    case = await _timed(account_db)
    await add_event(
        account_db,
        case.slot,
        case.author,
        "submitted",
        "unknown",
        timing=WorkTiming.unknown(minutes(5)),
    )

    assert await case.total(account_db) == TotalTime("unknown", None)


async def test_one_account_in_two_roles_is_one_person(account_db: AsyncSession) -> None:
    """同一個人用兩個角色時仍算同一人."""
    scene = await add_scene(account_db)
    slot, reviewer = scene.slots[0], scene.reviewer
    await submit_slot(account_db, slot)
    leading = await add_person(
        account_db, scene.task_id, "project_leader", reviewer.name, user_id=reviewer.user_id
    )
    for person, seconds in ((reviewer, 30), (leading, 80)):
        timing = WorkTiming.measured(minutes(1), seconds * 1000)
        await add_event(account_db, slot, person, "adjudicated", person.role, timing=timing)
    standings = GivenStandings().give(reviewer, slot, reviews=True)
    case = _Timed(scene, slot, reviewer, standings)

    assert await case.total(account_db) == TotalTime("measured", 80_000)


async def test_nobody_else_gets_a_total(account_db: AsyncSession) -> None:
    """其他人的結果沒有累計."""
    case = await _timed(account_db)
    scene, slot = case.scene, case.slot
    settled = await add_person(account_db, scene.task_id, "reviewer")
    other = await add_person(account_db, scene.task_id, "reviewer")
    case.standings.give(scene.arbiter, slot, arbitrates=True)
    case.standings.give(settled, slot, arbitrated=True)
    case.standings.give(scene.leader, slot, rules=True)

    for person in (case.author, other, scene.arbiter, settled, scene.leader):
        page = await activity(account_db, person, [slot], case.standings, task_id=scene.task_id)
        assert not fields_of(page[slot]) & TIME_FIELDS
        text = without_random(shown(page))
        assert [word for word in ("145", "total", "lead_time") if word in text] == []


async def test_more_than_a_page_is_refused_and_an_empty_page_asks_nothing(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """超過一百個時拒絕."""
    scene = await add_scene(account_db)
    author = replace(scene.annotators[0])
    too_many = [uuid.uuid4() for _ in range(MAX_ACTIVITY_UNITS + 1)]

    with pytest.raises(ValueError, match="too many slots"):
        await activity(account_db, author, too_many, task_id=scene.task_id)
    sent: list[str] = []
    engine = migrated_engine.sync_engine

    def note(_c: object, _cur: object, statement: str, *_: object) -> None:
        sent.append(statement)

    sqlalchemy_event.listen(engine, "before_cursor_execute", note)
    try:
        assert await activity(account_db, author, [], task_id=scene.task_id) == {}
    finally:
        sqlalchemy_event.remove(engine, "before_cursor_execute", note)

    assert [s for s in sent if "annotation_history_event" in s or "assignment" in s] == []
    assert await activity(account_db, author, too_many[1:], task_id=scene.task_id) == {}
