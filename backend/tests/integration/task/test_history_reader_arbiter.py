"""What an arbiter gets from the history of a slot (annotation-history D1–D3).

Covers the cells J1–J5 of ``system-analysis.md`` §誰看得到什麼 on both databases. That a slot is in
dispute or was arbitrated comes from ``GivenStandings``.
"""

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.history import GivenStandings, HistoryScene, add_scene, shown, submit_slot
from tests.support.history_reading import (
    CONTENT_FIELDS,
    TIME_FIELDS,
    Told,
    activity,
    assert_levels,
    assert_nothing_of,
    fields_of,
    only,
    tell,
    timeline,
)

pytestmark = pytest.mark.integration


class _Dispute:
    """Both annotators drafted and submitted, and the reviewer changed both answers."""

    def __init__(self, scene: HistoryScene) -> None:
        self.scene = scene
        self.drafts: list[Told] = []
        self.answers: list[Told] = []
        self.reviews: list[Told] = []


async def _dispute(db: AsyncSession) -> _Dispute:
    scene = await add_scene(db)
    found = _Dispute(scene)
    for which, (slot, author) in enumerate(zip(scene.slots, scene.annotators, strict=True)):
        first = which * 3 + 1
        found.drafts.append(await tell(db, slot, author, "draft_saved", first))
        found.answers.append(await tell(db, slot, author, "submitted", first + 1))
        await submit_slot(db, slot)
        found.reviews.append(await tell(db, slot, scene.reviewer, "modified", first + 2))
    return found


async def test_in_a_dispute_he_reads_every_annotation_and_the_claims_on_the_slot(
    account_db: AsyncSession,
) -> None:
    """仲裁者看得到兩位標記員的答案; 仲裁者看得到雙方已送出的主張; 其他單位的審核內容不在輸出裡."""
    case = await _dispute(account_db)
    disputed, other = case.scene.slots
    arbiter = case.scene.arbiter
    standings = GivenStandings().give(arbiter, disputed, arbitrates=True)
    task_id = case.scene.task_id

    rows = await timeline(account_db, arbiter, disputed, standings, task_id=task_id)

    of_other = case.reviews[1]
    assert_levels(rows, timed=[*case.answers, case.reviews[0]], row=[of_other])
    row = only(rows, of_other)
    assert (row.actor.acting_as, row.actor.name) == ("reviewer", case.scene.reviewer.name)
    assert not fields_of(row) & (CONTENT_FIELDS | TIME_FIELDS)
    assert await timeline(account_db, arbiter, other, standings, task_id=task_id) == rows


async def test_drafts_and_the_total_time_are_kept_from_him(account_db: AsyncSession) -> None:
    """草稿與累計不在仲裁者的輸出裡."""
    case = await _dispute(account_db)
    scene = case.scene
    standings = GivenStandings().give(scene.arbiter, scene.slots[0], arbitrates=True)

    rows = await timeline(
        account_db, scene.arbiter, scene.slots[0], standings, task_id=scene.task_id
    )
    page = await activity(account_db, scene.arbiter, scene.slots, standings, task_id=scene.task_id)

    assert_nothing_of(rows, *case.drafts)
    assert_nothing_of(page, *case.drafts)
    assert set(page) == set(scene.slots)
    assert "total" not in shown(page)


async def test_without_the_right_to_arbitrate_there_are_only_rows(
    account_db: AsyncSession,
) -> None:
    """沒有仲裁資格時拿不到標記員的內容."""
    case = await _dispute(account_db)
    scene = case.scene
    standings = GivenStandings().give(scene.arbiter, scene.slots[0], arbitrates=True)

    rows = await timeline(
        account_db, scene.reviewer, scene.slots[0], standings, task_id=scene.task_id
    )

    assert_levels(rows, row=[*case.answers, *case.reviews])


async def test_after_the_decision_he_keeps_the_slot_he_arbitrated(
    account_db: AsyncSession,
) -> None:
    """仲裁過的單位內容還在; 草稿、累計與其他單位的內容不在輸出裡."""
    case = await _dispute(account_db)
    scene = case.scene
    settled, other = scene.slots
    decision = await tell(account_db, settled, scene.arbiter, "adjudicated", 9)
    standings = GivenStandings().give(scene.arbiter, settled, arbitrated=True)

    rows = await timeline(account_db, scene.arbiter, settled, standings, task_id=scene.task_id)
    page = await activity(account_db, scene.arbiter, scene.slots, standings, task_id=scene.task_id)

    assert_levels(
        rows,
        timed=[case.answers[0], case.reviews[0], decision],
        row=[case.answers[1], case.reviews[1]],
    )
    assert_nothing_of(rows, *case.drafts)
    assert only(rows, decision).actor.acting_as == "arbiter"
    assert "total" not in shown(page)
    assert set(page) == {settled, other}


async def test_he_cannot_tell_that_a_judgement_is_not_submitted_yet(
    account_db: AsyncSession,
) -> None:
    """看不出審核員有還沒送出的判斷: it has no event, whatever the review side knows."""
    case = await _dispute(account_db)
    scene = case.scene
    disputed, other = scene.slots
    standings = GivenStandings().give(scene.arbiter, disputed, arbitrates=True)
    before = await timeline(account_db, scene.arbiter, disputed, standings, task_id=scene.task_id)

    standings.give(scene.reviewer, other, reviews=True)
    after = await timeline(account_db, scene.arbiter, disputed, standings, task_id=scene.task_id)

    assert after == before
