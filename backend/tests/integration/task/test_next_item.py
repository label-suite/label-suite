"""The next item is the one going on place by place would find (spec annotation-submission
"送出後說得出下一筆").

How long it takes is in ``test_next_item_volume.py``; here the yardstick is the pair of queries used
before #1483, and beside it the same thing worked out without SQL.
"""

import random
import uuid
from collections.abc import Iterator

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository.next_item import NEARBY, NextItemRepository
from tests.factories.accounts import add_user
from tests.support.next_item import (
    Made,
    Share,
    add_share,
    add_shares_of_a_task,
    as_before,
    one_by_one,
)

pytestmark = pytest.mark.integration


@pytest.fixture
async def people(account_db: AsyncSession) -> tuple[uuid.UUID, uuid.UUID]:
    """Return the accounts of the measured annotator and of another one."""
    found = [
        (await add_user(account_db, email=f"{name}@example.com", plain=None)).id
        for name in ("mine", "other")
    ]
    await account_db.commit()
    return found[0], found[1]


async def _found(db: AsyncSession, share: Share, after: int) -> int | None:
    """Return the place of the next item, which all three ways have to agree on."""
    item = share.items[after - 1]
    found = await NextItemRepository(db).next_unsubmitted(share.key, item)
    assert found == await as_before(db, share.key, item)
    assert found == one_by_one(share, after)
    await db.commit()
    return None if found is None else share.items.index(found) + 1


@pytest.mark.parametrize("away", [1, NEARBY, NEARBY + 1, 2 * NEARBY + 1])
async def test_the_next_one_is_far_away(
    account_db: AsyncSession, people: tuple[uuid.UUID, uuid.UUID], away: int
) -> None:
    """Scenario: 下一筆離得很遠: around the end of what is looked at first, at the very end of the
    list, and before where he is; the items between are the other one's or submitted."""
    items, after = 2 * NEARBY + 11, 10
    between: list[Made] = [
        Made(place, "other") if place % 2 else Made(place, done="submitted")
        for place in range(1, items + 1)
        if place not in (after, after + away, 3)
    ]
    here = Made(after, done="submitted")
    share = await add_share(
        account_db, *people, items, [*between, here, Made(after + away), Made(3)]
    )
    assert await _found(account_db, share, after) == after + away

    share = await add_share(account_db, *people, items, [*between, here, Made(3, done="saved")])
    assert await _found(account_db, share, after) == 3


async def test_what_was_just_submitted_is_never_the_next_one(
    account_db: AsyncSession, people: tuple[uuid.UUID, uuid.UUID]
) -> None:
    """Scenario: 剛送出的那一筆又變回還沒送出: it was taken back before this looks."""
    back = Made(2, taken_back=True)
    done = [Made(place, done="submitted") for place in (1, 3)]

    share = await add_share(account_db, *people, 4, [done[0], back, done[1], Made(4)])
    assert await _found(account_db, share, 2) == 4
    share = await add_share(account_db, *people, 4, [Made(1), back, done[1]])
    assert await _found(account_db, share, 2) == 1
    share = await add_share(account_db, *people, 3, [done[0], back, done[1]])
    assert await _found(account_db, share, 2) is None


def _made(draw: random.Random, items: int, rarely: float) -> Iterator[Made]:
    """Draw the slots of a run: up to three for an item, one of them mine at most."""
    done = (None, "saved", "submitted")
    for place in range(1, items + 1):
        whose = ["other", None, "mine" if draw.random() < 0.7 else "other"]
        for each in draw.sample(whose, draw.randint(1, 3)):
            # The rest of a run that is almost done is submitted.
            state = draw.choice(done) if draw.random() < rarely else "submitted"
            yield Made(
                place, each, state, taken_back=draw.random() < 0.2, excluded=draw.random() < 0.15
            )


@pytest.mark.parametrize("seed", range(24))
async def test_it_is_always_the_one_that_was_found_before(
    account_db: AsyncSession, people: tuple[uuid.UUID, uuid.UUID], seed: int
) -> None:
    """Whoever holds what and whatever was done, after every item he has: those that were just
    submitted and those that are open again, excluded ones included."""
    draw = random.Random(seed)  # noqa: S311 - the same runs every time
    items = draw.randint(2, 25)
    share = await add_share(
        account_db, *people, items, _made(draw, items, rarely=draw.choice((0.1, 0.5, 1.0)))
    )

    for after in sorted({each.place for each in share.made if each.whose == "mine"}):
        await _found(account_db, share, after)


@pytest.mark.parametrize("seed", range(12))
async def test_other_runs_of_the_task_do_not_get_in_the_way(
    account_db: AsyncSession, people: tuple[uuid.UUID, uuid.UUID], seed: int
) -> None:
    """The same two people had the same items in a cycle that was sent back, and others in a round
    that has ended. In each of the three runs the next one is found in that run alone."""
    draw = random.Random(seed)  # noqa: S311 - the same runs every time
    half = draw.randint(2, 12)
    made = [_made(draw, items, rarely=0.6) for items in (2 * half, half, half)]

    shares = await add_shares_of_a_task(account_db, *people, 2 * half, made)

    assert len({share.key.membership_id for share in shares}) == 1
    for share in shares:
        for after in sorted({each.place for each in share.made if each.whose == "mine"}):
            await _found(account_db, share, after)


@pytest.mark.parametrize("seed", range(4))
async def test_it_is_in_a_long_list_too(
    account_db: AsyncSession, people: tuple[uuid.UUID, uuid.UUID], seed: int
) -> None:
    """The same with more items than are looked at first, few of which are left."""
    draw = random.Random(seed)  # noqa: S311 - the same runs every time
    items = 3 * NEARBY
    share = await add_share(account_db, *people, items, _made(draw, items, rarely=0.004))

    mine = [each.place for each in share.made if each.whose == "mine"]
    for after in draw.sample(mine, 25):
        await _found(account_db, share, after)
