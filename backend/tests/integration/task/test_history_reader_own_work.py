"""Nobody reads the history of an item he still has to annotate himself (annotation-history D11).

Covers the spec ``annotation-history`` requirement "自己還沒送出標記時看不到同一筆的歷程" (cells
O1–O3). The three readers hold two memberships each, one to annotate and one to review or lead,
so what counts is the account.
"""

from dataclasses import dataclass

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.history import (
    GivenStandings,
    HistoryScene,
    Person,
    add_person,
    add_scene,
    add_slot_on,
    submit_slot,
)
from tests.support.history_reading import (
    Told,
    activity,
    assert_levels,
    assert_nothing_of,
    fields_of,
    tell,
    timeline,
)

pytestmark = pytest.mark.integration


@dataclass(frozen=True)
class _Owing:
    """An item others worked on, and three readers who each hold another slot of it."""

    scene: HistoryScene
    events: tuple[Told, Told]
    readers: tuple[Person, Person, Person]
    own_slots: tuple[object, ...]
    standings: GivenStandings


async def _owing(db: AsyncSession) -> _Owing:
    scene = await add_scene(db)
    slot, wang = scene.slots[0], scene.annotators[0]
    submitted = await tell(db, slot, wang, "submitted", 1)
    await submit_slot(db, slot)
    reviewed = await tell(db, slot, scene.reviewer, "modified", 2)
    readers = (scene.reviewer, scene.arbiter, scene.leader)
    own_slots = []
    for person in readers:
        as_annotator = await add_person(
            db, scene.task_id, "annotator", person.name, user_id=person.user_id
        )
        own_slots.append(await add_slot_on(db, slot, as_annotator.membership_id))
    standings = (
        GivenStandings()
        .give(scene.reviewer, slot, reviews=True)
        .give(scene.arbiter, slot, arbitrates=True)
        .give(scene.leader, slot, rules=True)
    )
    return _Owing(scene, (submitted, reviewed), readers, tuple(own_slots), standings)


async def test_the_history_is_empty_until_he_has_submitted_his_own(
    account_db: AsyncSession,
) -> None:
    """還沒送出自己的標記時歷程是空的: one has not begun, two have saved a draft."""
    case = await _owing(account_db)
    scene = case.scene
    for draft in case.own_slots[1:]:
        await submit_slot(account_db, draft, status="saved")  # type: ignore[arg-type]

    for person in case.readers:
        rows = await timeline(
            account_db, person, scene.slots[0], case.standings, task_id=scene.task_id
        )
        assert rows == ()
        assert_nothing_of(rows, *case.events)


async def test_the_reviewers_list_still_says_that_something_happened(
    account_db: AsyncSession,
) -> None:
    """審核員的清單仍有動作與時間."""
    case = await _owing(account_db)
    scene, slot = case.scene, case.scene.slots[0]
    reviewed = case.events[1]

    of_reviewer = await activity(
        account_db, scene.reviewer, [slot], case.standings, task_id=scene.task_id
    )
    of_leader = await activity(
        account_db, scene.leader, [slot], case.standings, task_id=scene.task_id
    )

    found = of_reviewer[slot]
    assert (found.last_action, found.last_at) == ("modified", reviewed.at)
    assert fields_of(found) == {"last_action", "last_at"}
    assert_nothing_of(of_reviewer, *case.events, content_only=True)
    assert of_leader == {}


async def test_once_he_has_submitted_everything_is_as_usual(account_db: AsyncSession) -> None:
    """送出自己的標記之後照常看得到."""
    case = await _owing(account_db)
    scene, slot = case.scene, case.scene.slots[0]
    for own in case.own_slots:
        await submit_slot(account_db, own)  # type: ignore[arg-type]

    async def reads(person: Person) -> object:
        return await timeline(account_db, person, slot, case.standings, task_id=scene.task_id)

    assert_levels(await reads(scene.reviewer), timed=case.events)  # type: ignore[arg-type]
    assert_levels(await reads(scene.arbiter), timed=case.events)  # type: ignore[arg-type]
    assert_levels(await reads(scene.leader), content=case.events)  # type: ignore[arg-type]
    page = await activity(account_db, scene.reviewer, [slot], case.standings, task_id=scene.task_id)
    total = getattr(page[slot], "total", None)
    assert total is not None
    assert total.lead_time_ms == sum(event.lead_ms for event in case.events)


async def test_work_he_owes_in_another_run_does_not_count(account_db: AsyncSession) -> None:
    """別的回合還沒送出不影響這一回合."""
    scene = await add_scene(account_db, revealed=True)
    slot, reviewer = scene.slots[0], scene.reviewer
    submitted = await tell(account_db, slot, scene.annotators[0], "submitted", 1)
    await submit_slot(account_db, slot)
    later = await add_scene(account_db, people=scene)
    as_annotator = await add_person(
        account_db, scene.task_id, "annotator", reviewer.name, user_id=reviewer.user_id
    )
    await add_slot_on(account_db, later.slots[0], as_annotator.membership_id)
    standings = GivenStandings().give(reviewer, slot, reviews=True)

    rows = await timeline(account_db, reviewer, slot, standings, task_id=scene.task_id)

    assert_levels(rows, timed=[submitted])
