"""What a reviewer gets from the history of a slot (annotation-history D1–D3).

Covers the cells R1–R4 of ``system-analysis.md`` §誰看得到什麼 on both databases. Whose slot it is
comes from ``GivenStandings``, because the review tables do not exist yet; without it a
reviewer gets the least there is.
"""

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_list import exclude_slot
from tests.support.history import (
    GivenStandings,
    HistoryScene,
    add_scene,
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

pytestmark = pytest.mark.integration


async def _three_events(
    db: AsyncSession, scene: HistoryScene, which: int, first: int = 1
) -> tuple[Told, Told, Told]:
    """Draft, submit and review one of the slots."""
    slot, author = scene.slots[which], scene.annotators[which]
    draft = await tell(db, slot, author, "draft_saved", first)
    submitted = await tell(db, slot, author, "submitted", first + 1)
    await submit_slot(db, slot)
    return draft, submitted, await tell(db, slot, scene.reviewer, "modified", first + 2)


async def test_the_reviewer_of_the_slot_gets_everything(account_db: AsyncSession) -> None:
    """審核員看得到自己單位的內容與耗時: assigned to him, or reviewed by him before."""
    scene = await add_scene(account_db)
    slot = scene.slots[0]
    events = await _three_events(account_db, scene, 0)
    standings = GivenStandings()

    for person in (scene.reviewer, scene.arbiter):
        standings.give(person, slot, reviews=True)
        rows = await timeline(account_db, person, slot, standings, task_id=scene.task_id)

        assert_levels(rows, timed=events)
        assert [row.id for row in rows or ()] == [event.id for event in reversed(events)]
        for event in events:
            timing = getattr(only(rows, event), "timing", None)
            assert (timing.state, timing.lead_time_ms) == ("measured", event.lead_ms)


async def test_a_slot_that_was_never_submitted_tells_a_reviewer_nothing(
    account_db: AsyncSession,
) -> None:
    """還沒送出的單位沒有任何事件."""
    scene = await add_scene(account_db)
    slot = scene.slots[0]
    draft = await tell(account_db, slot, scene.annotators[0], "draft_saved", 1)
    await submit_slot(account_db, slot, status="saved")
    standings = GivenStandings().give(scene.reviewer, slot, reviews=True)

    rows = await timeline(account_db, scene.reviewer, slot, standings, task_id=scene.task_id)

    assert rows == ()
    assert_nothing_of(rows, draft)


async def test_the_other_slots_are_only_known_to_have_happened(
    account_db: AsyncSession,
) -> None:
    """看得到別的單位有哪些已送出的事件; 別的單位的內容、草稿與耗時不在輸出裡."""
    scene = await add_scene(account_db)
    mine, other = scene.slots
    of_mine = await _three_events(account_db, scene, 0)
    draft, *of_other = await _three_events(account_db, scene, 1, first=4)
    standings = GivenStandings().give(scene.reviewer, mine, reviews=True)

    own = await timeline(account_db, scene.reviewer, mine, standings, task_id=scene.task_id)
    neither = await timeline(account_db, scene.arbiter, other, standings, task_id=scene.task_id)

    assert_levels(own, timed=of_mine, row=of_other)
    assert_levels(neither, row=[*of_mine[1:], *of_other])
    for rows in (own, neither):
        assert_nothing_of(rows, draft)
        for event in of_other:
            row = only(rows, event)
            assert not fields_of(row) & (CONTENT_FIELDS | TIME_FIELDS)
            assert (row.actor.name, row.occurred_at) == (event.actor.name, event.at)


async def test_without_any_review_data_a_reviewer_gets_rows_and_a_leader_nothing(
    account_db: AsyncSession,
) -> None:
    """還沒有審核資料時審核員與負責人得到最少: through the source every endpoint will use."""
    scene = await add_scene(account_db)
    slot = scene.slots[0]
    draft, submitted, reviewed = await _three_events(account_db, scene, 0)

    rows = await timeline(account_db, scene.reviewer, slot, task_id=scene.task_id)
    of_leader = await timeline(account_db, scene.leader, slot, task_id=scene.task_id)

    assert_levels(rows, row=[submitted, reviewed])
    assert_nothing_of(rows, draft)
    assert of_leader == ()


async def test_an_excluded_slot_keeps_the_history_of_what_was_submitted(
    account_db: AsyncSession,
) -> None:
    scene = await add_scene(account_db)
    slot = scene.slots[0]
    events = await _three_events(account_db, scene, 0)
    excluded = await tell(account_db, slot, scene.leader, "excluded", 4)
    await exclude_slot(account_db, slot)
    standings = GivenStandings().give(scene.reviewer, slot, reviews=True)

    rows = await timeline(account_db, scene.reviewer, slot, standings, task_id=scene.task_id)

    assert_levels(rows, timed=[*events, excluded])


async def test_a_reviewer_gets_no_email_and_no_identifier_of_a_person(
    account_db: AsyncSession,
) -> None:
    """讀出姓名而沒有 Email 與識別碼."""
    scene = await add_scene(account_db)
    _, submitted, _ = await _three_events(account_db, scene, 0)

    rows = await timeline(account_db, scene.arbiter, scene.slots[0], task_id=scene.task_id)

    author = scene.annotators[0]
    actor = only(rows, submitted).actor
    assert (actor.acting_as, actor.name, actor.deleted_code) == ("annotator", author.name, None)
    text = shown(rows)
    for hidden in (str(author.user_id), str(author.membership_id), "@example.com"):
        assert hidden not in text
