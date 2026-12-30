"""Looking for the next item goes through the share and the list a fixed number of times, whatever
PostgreSQL knows (spec annotation-submission "送出後說得出下一筆"; next-item-lookup sd §找下一筆).

The seconds are measured by ``scripts/measure-annotation-reads.mjs``. That what is found is right is
in ``test_next_item.py``.
"""

import uuid

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.repository.next_item import NEARBY, NextItemRepository
from tests.factories.accounts import add_user
from tests.support.next_item import Made, Share, add_share, one_by_one
from tests.support.query_plans import (
    Asked,
    asked_of,
    run_walked_per_row,
    scanned_per_row,
    visits_of,
)

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

OWN, ITEMS = 1_000, 2_000
"""His items and those of the list; every other one is his."""
MOST = 3 * (OWN + ITEMS)
"""How many rows a statement may look at; once per slot would be two millions."""


NEAR = 3 * NEARBY
"""The same when the next one is close by: the places right after, their slots and records. How long
the list is may not matter then, whatever plan is taken; the list is longer than this."""


def _made(excluded: int = 0) -> list[Made]:
    """Return a run in which only his last item is left; of his first ones some are excluded."""
    return [
        Made(place, done="submitted", excluded=place <= 2 * excluded)
        if place % 2 == 0 and place < ITEMS
        else Made(place, "mine" if place == ITEMS else "other")
        for place in range(1, ITEMS + 1)
    ]


async def _people(db: AsyncSession) -> tuple[uuid.UUID, uuid.UUID]:
    mine, other = [
        (await add_user(db, email=f"{uuid.uuid4().hex}@example.com", plain=None)).id
        for _ in range(2)
    ]
    await db.commit()
    return mine, other


async def _asked(engine: AsyncEngine, share: Share, after: int) -> list[Asked]:
    """Look for the next item after a place and return what the database was asked."""
    async with AsyncSession(engine) as db:
        with asked_of(engine.sync_engine) as asked:
            found = await NextItemRepository(db).next_unsubmitted(share.key, share.items[after - 1])
    assert found == one_by_one(share, after) == share.items[-1]
    return list(asked)


@pytest.mark.parametrize("situation", ["never counted", "counted before", "just counted"])
async def test_the_list_is_not_gone_through_for_each_item(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, situation: str
) -> None:
    """Scenario: 統計不認得這次執行時也找得快: with the next one near by and far away, by the plans
    made for the values and by those PostgreSQL may keep."""
    engine: AsyncEngine = app.state.engine
    if situation == "counted before":
        await add_share(account_db, *await _people(account_db), ITEMS, _made())
        await account_db.execute(text("ANALYZE"))
        await account_db.commit()
    share = await add_share(account_db, *await _people(account_db), ITEMS, _made())
    if situation == "just counted":
        await account_db.execute(text("ANALYZE"))
        await account_db.commit()

    for after in (2, ITEMS - NEARBY + 2):
        asked = await _asked(engine, share, after)
        assert len(asked) <= 3
        if engine.dialect.name == "sqlite":
            async with engine.connect() as conn:
                for each in asked:
                    assert await conn.run_sync(run_walked_per_row, each) == set(), each[0]
                    assert await conn.run_sync(scanned_per_row, each) == [], each[0]
            continue
        for generic in (False, True):
            visits = await visits_of(engine, asked, generic=generic)
            assert max(visits) <= (MOST if after == 2 else NEAR), (after, generic, visits)


async def test_the_same_is_found_beside_some_exclusions(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Of so small a table PostgreSQL may look at every row for each slot, so nothing is counted."""
    share = await add_share(account_db, *await _people(account_db), ITEMS, _made(excluded=30))

    for after in (2, 100, ITEMS - NEARBY + 2):
        await _asked(app.state.engine, share, after)
