"""Who reviews what is submitted in a trial round.

Spec review-assignment "試標同一筆交給同一位審核員".

One reviewer sees what all annotators made of an item, so work is counted and handed out by the
item. The reviews somebody already sent are prepared (#1229).
"""

from datetime import timedelta

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_list import ok_data
from tests.support.history import add_slot_on
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import REVIEWED_AT, give_unit, review_unit

pytestmark = pytest.mark.integration

JIA, YI, BING = range(3)


async def _share(floor: Floor, number: int = 0) -> None:
    """Give the item of a slot to every other annotator as well."""
    for annotator in floor.annotators[1:]:
        slot = await add_slot_on(floor.db, floor.slots[number], annotator.member)
        floor.holders[slot] = annotator
        floor.slots = (*floor.slots, slot)


async def test_one_item_of_a_trial_goes_to_one_reviewer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S424] Scenario: 試標同一筆交給同一位."""
    floor = await add_floor(
        client, account_db, kind="dry_run", reviewers=2, pending=[JIA], annotators=3
    )
    await _share(floor)
    await floor.submit(0)
    assert await floor.given(floor.slots[0]) == [YI]
    await review_unit(account_db, floor.prepared[0], floor.reviewers[JIA], settled=True)

    await floor.submit(1)

    assert await floor.given(*floor.slots[:2]) == [YI, YI]


@pytest.mark.parametrize(
    ("sent", "gone", "expected"),
    [((YI,), (YI,), JIA), ((YI, JIA), (YI,), JIA), ((YI, JIA), (YI, JIA), BING)],
    ids=["still has the item", "reviewed it last", "both are gone"],
)
async def test_an_item_stays_with_its_reviewer_as_long_as_it_can(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    sent: tuple[int, ...],
    gone: tuple[int, ...],
    expected: int,
) -> None:
    """Scenario: 換過審核員的試標還是盡量交給同一位; what was reviewed never moves."""
    floor = await add_floor(
        client, account_db, kind="dry_run", pending=[JIA, JIA, JIA], annotators=3
    )
    await _share(floor)
    members = floor.reviewers
    for number, who in enumerate((YI, JIA)):
        ok_data(await floor.write(floor.slots[number]))
        if who in sent:
            hours = REVIEWED_AT + timedelta(hours=number)
            await review_unit(account_db, floor.slots[number], members[who], settled=True, at=hours)
        else:
            await give_unit(account_db, floor.slots[number], members[who])
    for who in gone:
        assert (await floor.set_status(members[who], "disabled")).status_code == 200

    await floor.submit(2)

    assert await floor.given(*floor.slots) == [YI, JIA, expected]
