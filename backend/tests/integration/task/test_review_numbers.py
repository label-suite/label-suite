"""The review load of member management counts real reviews.

Spec review-submission "送出過的審核跟著人走而且留得住"; spec 03-03 §成員管理 第 16 條, §移除與停用
的後果.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_list import set_task
from tests.support.annotation_writes import label
from tests.support.review_floor import Floor, add_floor
from tests.support.review_sending import desk, really_review
from tests.support.task_members import overview
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

JIA, YI = range(2)


async def _load(floor: Floor, member: uuid.UUID) -> dict[str, Any]:
    rows = (await overview(floor.ready.leader, floor.ready.id))["members"]["items"]
    [load] = [each["reviewLoad"] for each in rows if each["id"] == str(member)]
    assert isinstance(load, dict)
    return load


async def _round(floor: Floor, count: int) -> list[uuid.UUID]:
    """Publish another round and submit all of it."""
    who = floor.annotators[0]
    run = await add_trial_round(floor.db, floor.ready.id, holders=[who.member] * count)
    await set_task(floor.db, floor.ready.id, status="dry_run_in_progress")
    for slot in run.slots:
        floor.holders[slot] = who
        assert (await floor.write(slot, label())).status_code == 200
    return list(run.slots)


async def test_the_assigned_reviews_are_worked_out(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S174] 審核負荷的已指派是推導值: two rounds of this cycle, and none of the last."""
    db = account_db
    floor = await add_floor(client, db, kind="dry_run", reviewers=1, slots=4)
    [jia] = floor.reviewers
    await floor.submit(*range(4))
    for slot in floor.slots:
        await really_review(floor, slot, jia, settled=True)
    assert (await _load(floor, jia))["completed"] == 4
    await close_current_cycle(db, floor.ready.id)
    # The last review of a round ends it, so the next one is another of the same cycle.
    for slot in await _round(floor, 1):
        await really_review(floor, slot, jia, settled=True)
    reviewed, disputed, *waiting = await _round(floor, 4)
    await really_review(floor, reviewed, jia, settled=True)
    await really_review(floor, disputed, jia, times=2)

    assert len(waiting) == 2
    assert await _load(floor, jia) == {"assigned": 5, "pending": 2, "completed": 3}


@pytest.mark.parametrize("others", [1, 0], ids=["another reviewer", "nobody else"])
async def test_a_removed_reviewer_leaves_what_he_reviewed(
    client: httpx.AsyncClient, account_db: AsyncSession, others: int
) -> None:
    """[03-03-S326] 移除有待審的審核員: the three that waited go, the two he reviewed stay."""
    db = account_db
    floor, jia = await desk(client, db, reviewers=1 + others, slots=5)
    *waiting, settled, disputed = floor.slots
    await jia.sent(settled)
    await jia.sent(disputed, {"single_label": {"decision": "bypass"}})
    assert await _load(floor, jia.who.member) == {"assigned": 5, "pending": 3, "completed": 2}

    assert (await floor.remove(jia.who.member)).status_code == 204

    taken = YI if others else None
    assert await floor.given(*waiting) == [taken] * 3
    assert await floor.given(settled, disputed) == [JIA] * 2
    assert await floor.unassigned() == (0 if others else 3)
    if others:
        load = await _load(floor, floor.reviewers[YI])
        assert load == {"assigned": 3, "pending": 3, "completed": 0}
