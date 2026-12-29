"""Where a reviewer goes on when he does not choose a unit himself (spec review-task-summary
"快速審核先開待審的，再開能仲裁的", "沒有可處理的單位時留在清單並說明").

What he can review is decided in one place (``test_review_actionable.py``); here is that the list
asks that place, for the caller, the stage and nothing else.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_list import exclude_slot
from tests.support.review_floor import Floor, add_floor
from tests.support.review_list import leave_the_roster, listed
from tests.support.review_sending import ONE, desk, really_review
from tests.support.review_summary import NEXT, told
from tests.support.review_units import review_unit
from tests.support.review_workspace import Reviewer, as_reviewer
from tests.support.ruling import really_rule
from tests.support.trial_rounds import close_current_cycle

pytestmark = pytest.mark.integration

NOTHING = {"count": 0, "hasBlocked": False, "next": None}
DISPUTE = {ONE: {"decision": "bypass", "reason": "made up"}}


async def _next(who: Reviewer, **how: Any) -> dict[str, Any]:
    """Return what he can review; the answer always names him by his own membership."""
    data = await told(who, NEXT, **how)
    assert data["reviewerId"] == str(who.member)
    found: dict[str, Any] = data["actionable"]
    return found


async def _unit(floor: Floor, slot: uuid.UUID) -> dict[str, str]:
    return {
        "unitId": str(slot),
        "datasetItemId": str(await floor.item_of(slot)),
        "annotatorId": str(floor.annotators[0].member),
    }


async def _jia(
    client: httpx.AsyncClient, db: AsyncSession, pending: list[int | None], **how: Any
) -> tuple[Floor, Reviewer]:
    """Return a dry run with these units and the first reviewer on its roster."""
    how = dict[str, Any](kind="dry_run", slots=0) | how
    floor = await add_floor(client, db, pending=pending, **how)
    return floor, await as_reviewer(client, floor, floor.reviewers[0])


async def test_the_first_one_he_does_not_have_to_annotate_himself(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S158] 快速審核導向可處理的單位, the platform's half: not the task's first item, which
    is somebody else's, and not his own first, which he still has to annotate."""
    floor, jia = await _jia(client, account_db, [1, 0, 0])
    _, owed, free = floor.prepared
    await jia.owes(owed)

    found = await _next(jia)

    assert found == {"count": 1, "hasBlocked": True, "next": await _unit(floor, free)}


async def test_the_list_the_summary_and_the_entry_count_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S180] 列舉只有一份來源, before and after one of the units is excluded."""
    floor, jia = await _jia(client, account_db, [0] * 4)

    for left in (4, 3):
        found = await _next(jia)
        summary = await told(jia)
        assert (await listed(jia))["total"] == left
        assert (summary["unitCount"], summary["pendingCount"]) == (left, left)
        assert found["count"] == left
        assert found["next"] == await _unit(floor, floor.prepared[4 - left])
        await exclude_slot(account_db, floor.prepared[4 - left])


async def test_no_kind_of_task_is_treated_differently(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S193] 優先序不依任務分流: other output types, the same place in the list."""
    places = []
    for name, outputs in (("a", ("single_label",)), ("b", ("free_text", "multi_label"))):
        floor, jia = await _jia(client, account_db, [0, 1, 0, 0], name=name, outputs=outputs)
        await review_unit(account_db, floor.prepared[0], jia.member, settled=True)
        await jia.owes(floor.prepared[2])
        found = await _next(jia)
        unit = uuid.UUID(found["next"]["unitId"])
        places.append((floor.prepared.index(unit), found["count"], found["hasBlocked"]))

    assert places == [(3, 1, True)] * 2


async def test_a_dispute_he_can_rule_on_comes_after_what_waits(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 爭議中的單位接在待審之後; and one that was ruled on is none."""
    db = account_db
    floor, _ = await _jia(client, db, [0], reviewers=1, arbiters=1)
    [dispute] = floor.prepared
    await really_review(floor, dispute, floor.reviewers[0])
    arbiter = await as_reviewer(client, floor, floor.reviewers[1])

    found = await _next(arbiter)
    await really_rule(arbiter, dispute, "neither")

    assert found == {"count": 1, "hasBlocked": False, "next": await _unit(floor, dispute)}
    assert (await listed(arbiter))["items"][0]["action"] == "edit"
    assert await _next(arbiter) == NOTHING


async def test_three_places_say_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 三處的可處理是同一份: a review sent for real, its final card and the list."""
    floor, jia = await desk(client, account_db, slots=4)
    owed, sent, *_ = floor.slots
    await jia.who.owes(owed)

    after = (await jia.sent(sent))["actionable"]
    card = (await jia.who.unit(sent))["finalCard"]["remaining"]
    found = await _next(jia.who)

    assert found == after
    assert {name: found[name] for name in ("count", "hasBlocked")} == card
    assert (found["count"], found["hasBlocked"]) == (2, True)
    assert found["next"]["unitId"] == str(floor.slots[2])


async def test_a_finalized_unit_he_would_have_to_annotate_first_blocks_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只有自己還沒送出的單位而且都已定稿."""
    floor, jia = await _jia(client, account_db, [0])
    await jia.owes(floor.prepared[0])
    before = await _next(jia)
    await review_unit(account_db, floor.prepared[0], jia.member, settled=True)

    assert before == NOTHING | {"hasBlocked": True}
    assert await _next(jia) == NOTHING


async def test_off_the_roster_there_is_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The units are still his and in his list, but he cannot review them any more."""
    floor, jia = await _jia(client, account_db, [0, 0])
    await jia.owes(floor.prepared[0])
    await leave_the_roster(floor, jia.member)

    assert (await listed(jia))["total"] == 2
    assert await _next(jia) == NOTHING


async def test_only_the_stage_that_is_looked_at_counts(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    floor, jia = await _jia(client, account_db, [0])
    now, other = await _next(jia), await _next(jia, runType="official_run")
    await close_current_cycle(account_db, floor.ready.id)

    assert (now["count"], other) == (1, NOTHING)
    assert await _next(jia) == NOTHING


async def test_nobody_else_can_be_asked_for(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Neither a reviewer in the address nor what the list is filtered by changes the answer."""
    floor, jia = await _jia(client, account_db, [1, 0])
    yi = str(floor.reviewers[1])

    plain = await told(jia, NEXT)

    for more in ({"reviewer_id": yi}, {"reviewerId": yi}, {"state": "finalized", "search": "x"}):
        assert await told(jia, NEXT, **more) == plain
    assert plain["actionable"]["next"] == await _unit(floor, floor.prepared[1])
