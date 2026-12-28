"""What a project leader gets from the history of a slot (annotation-history D1–D3).

Covers the cells L1–L3 of ``system-analysis.md`` §誰看得到什麼 on both databases. That an item waits
for him comes from ``GivenStandings``.
"""

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.history import (
    GivenStandings,
    HistoryScene,
    add_person,
    add_scene,
    shown,
    submit_slot,
)
from tests.support.history_reading import (
    TIME_FIELDS,
    Told,
    activity,
    assert_levels,
    assert_nothing_of,
    only,
    tell,
    timeline,
)

pytestmark = pytest.mark.integration


async def _worked_on(
    db: AsyncSession, scene: HistoryScene, first: int = 1
) -> tuple[list[Told], list[Told]]:
    """Let both annotators, the reviewer and the arbiter act; return the drafts and the rest."""
    drafts, sent = [], []
    for which, (slot, author) in enumerate(zip(scene.slots, scene.annotators, strict=True)):
        drafts.append(await tell(db, slot, author, "draft_saved", first + which * 2))
        sent.append(await tell(db, slot, author, "submitted", first + which * 2 + 1))
        await submit_slot(db, slot)
    sent.append(await tell(db, scene.slots[0], scene.reviewer, "modified", first + 4))
    sent.append(await tell(db, scene.slots[0], scene.arbiter, "adjudicated", first + 5))
    return drafts, sent


@pytest.mark.parametrize("which", [0, 1], ids=["this-slot", "the-other-slot"])
async def test_while_he_has_to_decide_he_reads_what_was_submitted(
    account_db: AsyncSession, which: int
) -> None:
    """負責人處置例外時看得到已送出的事件; 草稿與耗時不在負責人的輸出裡."""
    scene = await add_scene(account_db)
    drafts, sent = await _worked_on(account_db, scene)
    standings = GivenStandings().give(scene.leader, scene.slots[which], rules=True)

    rows = await timeline(
        account_db, scene.leader, scene.slots[0], standings, task_id=scene.task_id
    )

    assert_levels(rows, content=sent)
    assert_nothing_of(rows, *drafts)
    text = shown(rows)
    assert [str(event.lead_ms) for event in sent if str(event.lead_ms) in text] == []
    assert [name for name in TIME_FIELDS if f'"{name}"' in text] == []


async def test_a_decision_on_one_item_opens_no_other(account_db: AsyncSession) -> None:
    """正在處置的那一筆讀得到; 其他資料什麼都沒有."""
    scene = await add_scene(account_db)
    other = await add_scene(account_db, people=scene)
    _, sent = await _worked_on(account_db, scene)
    _, elsewhere = await _worked_on(account_db, other, first=10)
    standings = GivenStandings().give(scene.leader, scene.slots[0], rules=True)

    first = await timeline(
        account_db, scene.leader, scene.slots[0], standings, task_id=scene.task_id
    )
    second = await timeline(
        account_db, scene.leader, other.slots[0], standings, task_id=scene.task_id
    )
    page = await activity(
        account_db,
        scene.leader,
        [*scene.slots, *other.slots],
        standings,
        task_id=scene.task_id,
    )

    assert_levels(first, content=sent)
    assert second == ()
    assert set(page) == set(scene.slots)
    assert_nothing_of(page, *elsewhere)


async def test_the_project_leader_and_the_arbiter_are_told_apart(
    account_db: AsyncSession,
) -> None:
    """仲裁者與專案負責人的裁定分得開."""
    scene = await add_scene(account_db)
    slot = scene.slots[0]
    await submit_slot(account_db, slot)
    by_arbiter = await tell(account_db, slot, scene.arbiter, "adjudicated", 1)
    by_leader = await tell(account_db, slot, scene.leader, "adjudicated", 2)

    rows = await timeline(account_db, scene.reviewer, slot, task_id=scene.task_id)

    assert only(rows, by_arbiter).actor.acting_as == "arbiter"
    assert only(rows, by_leader).actor.acting_as == "project_leader"


async def test_only_the_role_he_acts_in_counts(account_db: AsyncSession) -> None:
    """負責人以標記員身分只看得到自己的事件; 換成專案負責人身分才照負責人的規則."""
    scene = await add_scene(account_db, revealed=True)
    slot, other = scene.slots
    both, colleague = scene.annotators
    as_leader = await add_person(
        account_db, scene.task_id, "project_leader", both.name, user_id=both.user_id
    )
    own = await tell(account_db, slot, both, "submitted", 1)
    of_colleague = await tell(account_db, other, colleague, "submitted", 2)
    for submitted in (slot, other):
        await submit_slot(account_db, submitted)
    reviewed = await tell(account_db, slot, scene.reviewer, "modified", 3)
    standings = GivenStandings().give(as_leader, slot, rules=True)

    annotating = await timeline(account_db, both, slot, standings, task_id=scene.task_id)
    leading = await timeline(account_db, as_leader, slot, standings, task_id=scene.task_id)

    assert_levels(annotating, content=[own], row=[reviewed])
    assert_nothing_of(annotating, of_colleague)
    assert_levels(leading, content=[own, of_colleague, reviewed])
