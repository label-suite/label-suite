"""Who reviews what an annotator submits (spec review-assignment; design D1, D2, D11).

Everything is submitted through the real route. The reviews somebody already has are prepared,
until one can be sent (#1229). The trial's rules are in ``test_review_assignment_trial.py``.
"""

from collections import Counter

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskReviewerRosterMember
from app.modules.task.work_states import RunType
from tests.factories.tasks import add_membership
from tests.support.annotation_list import ok_data
from tests.support.annotation_writes import label, stored
from tests.support.failing_writes import writes_of
from tests.support.review_floor import add_floor
from tests.support.review_units import review_unit, units_of_other_items
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

JIA, YI, BING = range(3)


async def test_every_review_unit_has_one_reviewer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S355] Scenario: 每個審核單位恰有一位審核員."""
    floor = await add_floor(client, account_db, slots=7, annotators=2)

    drafted = await floor.write(floor.slots[6], action="draft")
    await floor.submit(*range(6))

    ok_data(drafted)
    units = await floor.units()
    assert set(units) == set(floor.slots[:6])
    assert Counter(units.values()) == dict.fromkeys(floor.reviewers, 2)
    assert await units_of_other_items(account_db) == 0


@pytest.mark.parametrize(
    ("pending", "sent", "expected"),
    [
        ([JIA, JIA, JIA, YI, BING, BING], 0, YI),
        ([JIA, JIA, YI, YI, BING, BING], 0, JIA),
        ([YI, BING], 10, JIA),
    ],
    ids=["the least", "all the same", "what is sent does not count"],
)
async def test_a_new_unit_goes_to_whoever_has_the_least_pending(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    pending: list[int],
    sent: int,
    expected: int,
) -> None:
    """[04-02-S421] Scenario: 新的給待審最少的人."""
    floor = await add_floor(client, account_db, pending=[*pending, *[JIA] * sent])
    for slot in floor.prepared[len(pending) :]:
        await review_unit(account_db, slot, floor.reviewers[JIA], settled=True)
    before = await floor.units()

    await floor.submit(0)

    assert await floor.given(floor.slots[0]) == [expected]
    assert {slot: who for slot, who in (await floor.units()).items() if slot in before} == before


async def test_it_can_be_submitted_when_nobody_can_review(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S422] Scenario: 沒有人可分派時照樣送得出去; the arbiter left gets none."""
    floor = await add_floor(client, account_db, kind="dry_run", reviewers=1, arbiters=1)
    assert (await floor.set_status(floor.reviewers[0], "disabled")).status_code == 200
    before = await floor.unassigned()

    (data,) = await floor.submit(0)

    assert data["status"] == "submitted"
    assert await floor.units() == {floor.slots[0]: None}
    assert (before, await floor.unassigned()) == (0, 1)


@pytest.mark.parametrize("kind", ["official_run", "dry_run"])
async def test_a_changed_submission_keeps_its_reviewer(
    client: httpx.AsyncClient, account_db: AsyncSession, kind: RunType
) -> None:
    """[04-02-S423] Scenario: 改過再送不重新指派."""
    floor = await add_floor(client, account_db, kind=kind, reviewers=2, pending=[JIA])
    await floor.submit(0)
    assert await floor.given(*floor.prepared, floor.slots[0]) == [JIA, YI]
    await review_unit(account_db, floor.prepared[0], floor.reviewers[JIA], settled=True)
    before = await floor.units()

    ok_data(await floor.write(floor.slots[0], label("negative")))
    ok_data(await floor.write(floor.slots[0], label("negative")))

    assert await floor.units() == before
    assert await floor.pending() == {floor.reviewers[YI]: 1}


async def test_a_submission_that_cannot_be_assigned_is_not_taken(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 分派出錯時送出不成立, at the new unit and at its reviewer."""
    floor = await add_floor(client, account_db, slots=2)
    engine = app.state.engine.sync_engine
    with writes_of(engine) as writes:
        await floor.submit(0)
    own = [n for n, table in enumerate(writes, 1) if table == "annotation_review_unit"]
    assert len(own) == 2
    before = await stored(account_db)

    for point in own:
        with writes_of(engine, fail_at=point):
            refused = await floor.write(floor.slots[1])
        assert_status(refused, 500, "INTERNAL_ERROR")
        assert await stored(account_db) == before
        assert floor.slots[1] not in await floor.units()

    await floor.submit(1)
    assert await floor.given(floor.slots[1]) == [YI]


@pytest.mark.parametrize("alone", [True, False], ids=["the only reviewer", "with the least"])
async def test_whoever_annotated_an_item_may_review_it(
    client: httpx.AsyncClient, account_db: AsyncSession, alone: bool
) -> None:
    """Scenario: 標記這一筆的人也可以審它."""
    floor = await add_floor(
        client, account_db, reviewers=0 if alone else 1, pending=[] if alone else [JIA]
    )
    annotator = floor.annotators[0]
    user_id = await floor.user_of(annotator.member)
    if alone:
        await add_membership(
            account_db, task_id=floor.ready.id, user_id=user_id, task_role="project_leader"
        )
    own = await add_membership(
        account_db, task_id=floor.ready.id, user_id=user_id, task_role="reviewer"
    )
    account_db.add(
        TaskReviewerRosterMember(
            task_id=floor.ready.id,
            reviewer_membership_id=own.id,
            can_arbitrate=False,
            sort_order=1,
        )
    )
    await account_db.commit()

    await floor.submit(0)

    assert (await floor.units())[floor.slots[0]] == own.id
