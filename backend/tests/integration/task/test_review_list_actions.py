"""What a reviewer can do with a row of his list (spec 04-01 §每列的動作：編輯或仲裁).

Covers "每一列只有一個動作，去那個審核單位" of the spec review-unit-list, the platform's half.
"""

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.history import submit_slot
from tests.support.review_floor import add_floor
from tests.support.review_list import listed, make_arbiter, stored
from tests.support.review_sending import ONE, really_review
from tests.support.review_workspace import Reviewer, as_reviewer
from tests.support.ruling import really_rule

pytestmark = pytest.mark.integration


async def _actions(who: Reviewer) -> list[tuple[str, str]]:
    return [(row["state"], row["action"]) for row in (await listed(who))["items"]]


async def test_an_arbiter_who_did_not_review_it_arbitrates_a_dispute(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S126][04-01-S129] 爭議中且具資格就換成仲裁; 非爭議中不出現仲裁."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=1, arbiters=1, pending=[0, 1, 1], slots=0, kind="dry_run"
    )
    other, arbiter = floor.reviewers
    await really_review(floor, floor.prepared[0], other)
    await really_review(floor, floor.prepared[2], arbiter, settled=True)

    assert await _actions(await as_reviewer(client, floor, arbiter)) == [
        ("disputed", "arbitrate"),
        ("pending", "edit"),
        ("finalized", "edit"),
    ]


async def test_a_unit_that_was_ruled_on_is_edited_and_not_arbitrated(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S239] 裁定過的單位動作是編輯: for who ruled and for another arbiter."""
    floor = await add_floor(
        client, account_db, reviewers=1, arbiters=2, pending=[0], slots=0, kind="dry_run"
    )
    other, *arbiters = floor.reviewers
    await really_review(floor, floor.prepared[0], other)
    people = [await as_reviewer(client, floor, member) for member in arbiters]
    before = [await _actions(who) for who in people]

    await really_rule(people[0], floor.prepared[0], "neither")

    assert before == [[("disputed", "arbitrate")]] * 2
    assert [await _actions(who) for who in people] == [[("disputed", "edit")]] * 2


@pytest.mark.parametrize("membership", ["present", "former"])
async def test_nobody_arbitrates_what_his_account_reviewed(
    client: httpx.AsyncClient, account_db: AsyncSession, membership: str
) -> None:
    """[04-01-S127] 當事審核員不得仲裁."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=0, arbiters=2, pending=[1], slots=0, kind="dry_run"
    )
    _, arbiter = floor.reviewers
    await really_review(floor, floor.prepared[0], arbiter)
    if membership == "former":
        user = await floor.user_of(arbiter)
        await floor.remove(arbiter)
        arbiter = await floor.join(user)
        await make_arbiter(floor, arbiter)

    assert await _actions(await as_reviewer(client, floor, arbiter)) == [("disputed", "edit")]


async def test_without_the_mark_on_the_roster_nobody_arbitrates(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S128] 沒被勾進名冊就不得仲裁."""
    floor = await add_floor(
        client, account_db, reviewers=1, arbiters=1, pending=[0], slots=0, kind="dry_run"
    )
    await really_review(floor, floor.prepared[0], floor.reviewers[0])

    who = await as_reviewer(client, floor, floor.reviewers[0])

    assert await _actions(who) == [("disputed", "edit")]


async def test_nobody_is_kept_from_reviewing_what_he_annotated_himself(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S132] 不實作禁止審自己標的資料: once he submitted it, it is a row like any other."""
    floor = await add_floor(client, account_db, reviewers=1, pending=[0], slots=0, kind="dry_run")
    who = await as_reviewer(client, floor, floor.reviewers[0])
    own = await who.owes(floor.prepared[0])
    await submit_slot(account_db, own, outputs=[stored(ONE, {"paths": [["positive"]]})])
    await really_review(floor, own, who.member)

    assert await _actions(who) == [("pending", "edit"), ("disputed", "edit")]


async def test_the_action_is_told_also_while_he_owes_the_item(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The page shows it on a button that is out of use (api-contract)."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=1, arbiters=1, pending=[0, 1], slots=0, kind="dry_run"
    )
    other, arbiter = floor.reviewers
    await really_review(floor, floor.prepared[0], other)
    who = await as_reviewer(client, floor, arbiter)
    for slot in floor.prepared:
        await who.owes(slot)

    assert await _actions(who) == [("disputed", "arbitrate"), ("pending", "edit")]
