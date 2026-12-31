"""What a reviewer gets from the history of a slot (annotation-history D1–D3).

Covers the cells R1–R4 of ``system-analysis.md`` §誰看得到什麼 on both databases. Whose slot it is
comes from ``GivenStandings`` or, at the end, from the real review units; without either a
reviewer gets the least there is.
"""

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.history_types import HistoryContentRow, HistoryRow, HistoryTimedRow
from app.modules.task.service import REVIEW_STANDINGS, HistoryReader
from tests.factories.tasks import add_membership
from tests.support.annotation_list import exclude_slot
from tests.support.annotation_writes import label
from tests.support.history import (
    GivenStandings,
    HistoryScene,
    add_person,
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
from tests.support.leak_scan import sent_statements
from tests.support.review_floor import Floor, add_floor
from tests.support.review_sending import ONE, desk
from tests.support.review_units import give_unit, review_unit
from tests.support.review_workspace import as_reviewer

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


# --- 真的審核單位 -----------------------------------------------------------------------


async def _reads(floor: Floor, member: uuid.UUID, slot: uuid.UUID) -> list[type[HistoryRow]]:
    """Return how much a reviewer gets of each event of the slot, through the real source."""
    user_id = await floor.user_of(member)
    reader = HistoryReader(floor.db)
    viewer = await reader.viewer(floor.ready.id, user_id, "reviewer")
    assert viewer is not None
    rows = await reader.timeline(viewer, slot)
    await floor.db.commit()
    return [type(row) for row in rows]


async def test_whoever_has_the_unit_sees_what_is_in_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 單位歸他之後審核員看得到內容; the unit is assigned and handed over for real."""
    floor = await add_floor(client, account_db, reviewers=2)
    (slot,), (jia, yi) = floor.slots, floor.reviewers
    await floor.submit(0)
    assert await floor.given(slot) == [0]

    before = [await _reads(floor, member, slot) for member in (jia, yi)]
    assert (await floor.set_status(jia, "disabled")).is_success

    assert before == [[HistoryTimedRow], [HistoryRow]]
    assert await _reads(floor, yi, slot) == [HistoryTimedRow]


async def test_whoever_reviewed_it_sees_it_after_joining_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 審過的人重新加入後仍看得到; what was only assigned to the old membership is not."""
    floor = await add_floor(client, account_db, reviewers=1, slots=2)
    jia = floor.reviewers[0]
    await floor.submit(0, 1)
    await review_unit(account_db, floor.slots[0], jia, settled=True)
    user_id = await floor.user_of(jia)
    assert (await floor.remove(jia)).is_success
    again = await floor.join(user_id)
    await give_unit(account_db, floor.slots[1], jia)

    assert await _reads(floor, again, floor.slots[0]) == [HistoryTimedRow]
    assert await _reads(floor, again, floor.slots[1]) == [HistoryRow]


async def test_only_a_reviewer_has_a_standing_and_all_slots_are_read_at_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Somebody who also leads the task gets nothing more while acting as its leader."""
    floor = await add_floor(client, account_db, reviewers=1, slots=5)
    jia = floor.reviewers[0]
    await floor.submit(*range(5))
    user_id = await floor.user_of(jia)
    await add_membership(
        account_db, task_id=floor.ready.id, user_id=user_id, task_role="project_leader"
    )
    reader = HistoryReader(account_db)
    reviewer = await reader.viewer(floor.ready.id, user_id, "reviewer")
    leader = await reader.viewer(floor.ready.id, user_id, "project_leader")
    assert reviewer is not None and leader is not None

    with sent_statements(account_db.get_bind().engine) as sent:
        found = await REVIEW_STANDINGS.standings(account_db, reviewer, floor.slots)
        reads = len(sent)
        nothing = await REVIEW_STANDINGS.standings(account_db, leader, floor.slots)

    assert {slot for slot, each in found.items() if each.reviews} == set(floor.slots)
    assert not any(each.arbitrates or each.arbitrated or each.rules for each in found.values())
    assert (reads, dict(nothing)) == (3, {})


# --- the card of a settled unit ---------------------------------------------------------


async def _chain(floor: Floor, member: uuid.UUID, role: TaskRole, slot: uuid.UUID) -> list[str]:
    """Return the actions a member gets for the card of a unit, the oldest first."""
    reader = HistoryReader(floor.db)
    viewer = await reader.viewer(floor.ready.id, await floor.user_of(member), role)
    assert viewer is not None
    rows = await reader.settled_chain(viewer, slot)
    await floor.db.commit()
    assert {type(row) for row in rows} <= {HistoryContentRow}
    return [row.action for row in rows]


async def test_only_a_settled_unit_has_a_chain_and_only_for_a_reviewer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只有已定稿的單位有."""
    db = account_db
    floor, jia = await desk(client, db, slots=3, reviewers=3, arbiters=1)
    pending, disputed, settled = floor.slots
    assert (await floor.write(settled, label("neutral"))).status_code == 200
    changed = {ONE: {**label("negative"), "decision": "modify", "reason": "one"}}
    await jia.sent(disputed, changed)
    await jia.sent(settled, changed)
    await jia.sent(settled)
    _, other, owing, arbiter = floor.reviewers
    await (await as_reviewer(client, floor, owing)).owes(settled)
    leads = (await add_person(db, floor.ready.id, "project_leader")).membership_id
    people: list[tuple[uuid.UUID, TaskRole]] = [
        (floor.reviewers[0], "reviewer"),
        (other, "reviewer"),
        (arbiter, "reviewer"),
        (owing, "reviewer"),
        (floor.annotators[0].member, "annotator"),
        (leads, "project_leader"),
    ]

    told = {
        unit: [await _chain(floor, member, role, unit) for member, role in people]
        for unit in floor.slots
    }

    assert told[pending] == told[disputed] == [[]] * 6
    assert told[settled] == [["submitted", "submitted", "modified", "accepted"]] * 3 + [[]] * 3


async def test_the_other_uses_do_not_change_when_a_unit_is_settled(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 別的用途不變: another reviewer still sees rows, without a reason or an answer."""
    floor, jia = await desk(client, account_db)
    [slot] = floor.slots
    _, other = floor.reviewers
    await jia.sent(slot, {ONE: {"decision": "bypass", "reason": "one"}})

    before = await _reads(floor, other, slot)
    await jia.sent(slot)
    after = await _reads(floor, other, slot)

    assert (before, after) == ([HistoryRow] * 2, [HistoryRow] * 3)
