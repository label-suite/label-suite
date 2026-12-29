"""A reviewer's list does not cost more for what others have (reviewer-list-rows D7).

Covers "統計還不認得的執行不會每一個單位走一遍" of the spec review-unit-list. The seconds are
measured by hand with ``scripts/measure-annotation-reads.mjs``; here is what makes them possible.
"""

from collections.abc import Awaitable, Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.annotation_list import ok_data
from tests.support.browser import Browser
from tests.support.query_plans import Asked, asked_of, read_whole, visits_of
from tests.support.review_list import ITEM, ZONE, ask
from tests.support.review_run_volume import LargeReview, add_large_review, clear_large_review
from tests.support.task_list import sign_in, user_id_of

pytestmark = pytest.mark.integration

SMALL, LARGE = 20, 200_000
UNKNOWN = 1_000
PASSES = 3
"""How often a statement may go through a run; once per unit would be 100 times and more."""

type Use = Callable[[Browser, LargeReview], Awaitable[Any]]


def _page(**params: Any) -> Use:
    async def use(browser: Browser, run: LargeReview) -> Any:
        return ok_data(await ask(browser, run.task_id, runType=run.run_type, **params))

    return use


async def _item(browser: Browser, run: LargeReview) -> Any:
    return ok_data(await ask(browser, run.task_id, ITEM, item=run.item_id, runType=run.run_type))


def _uses(limit: int) -> dict[str, Use]:
    """Return everything the list is asked for, with pages of ``limit`` rows."""
    found = {"timeZone": ZONE, "limit": limit}
    return {
        "first page": _page(limit=limit),
        "pending": _page(state="pending", limit=limit),
        "disputed": _page(state="disputed", limit=limit),
        "finalized": _page(state="finalized", limit=limit),
        "one word": _page(search="text", **found),
        "one annotator": _page(search="Annotator 9", **found),
        "a code": _page(search="#", **found),
        "a time": _page(search="2026", state="disputed", **found),
        "one item": _item,
    }


async def _asked(engine: AsyncEngine, browser: Browser, run: LargeReview, use: Use) -> list[Asked]:
    with asked_of(engine.sync_engine) as asked:
        await use(browser, run)
    return list(asked)


@pytest.mark.parametrize(("per_item", "disputed"), [(1, 0), (1, 100), (3, 0), (3, 100)])
async def test_a_run_the_statistics_do_not_know_yet_is_not_read_per_unit(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    per_item: int,
    disputed: int,
) -> None:
    """A run counts as almost empty until PostgreSQL has looked again, which can take long.

    It then takes any index that begins with the run to be as good as the whole key, and a join to
    be as good as looking one row up. Neither may be left to it. SQLite counts no rows.
    """
    engine: AsyncEngine = app.state.engine
    how = {"items": UNKNOWN, "reviewers": 10, "per_item": per_item, "disputed": disputed}
    how["trial"] = per_item > 1
    await sign_in(client, account_db, "before@example.com")
    who = await sign_in(client, account_db, "after@example.com")
    await add_large_review(account_db, await user_id_of(account_db, "before@example.com"), **how)
    await account_db.execute(text("ANALYZE"))
    await account_db.commit()
    run = await add_large_review(
        account_db, await user_id_of(account_db, "after@example.com"), **how
    )

    uses = _uses(100)
    told = await uses["first page"](who, run)
    assert told["unitCount"] == UNKNOWN * per_item // 10 + (disputed * 9 // 10)
    for name, use in uses.items():
        visits = await visits_of(engine, await _asked(engine, who, run, use))
        assert max(visits, default=0) <= PASSES * UNKNOWN * per_item, (name, sorted(visits)[-3:])


async def test_the_statements_are_as_many_in_a_run_of_two_hundred_thousand(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """And none of them reads all units, slots or answers of the run.

    How many there are may depend on the page, so both have the two rows the small run gives him.
    """
    engine: AsyncEngine = app.state.engine
    people = []
    for name, items in (("small", SMALL), ("large", LARGE)):
        who = await sign_in(client, account_db, f"{name}@example.com")
        user = await user_id_of(account_db, f"{name}@example.com")
        run = await add_large_review(account_db, user, items=items, reviewers=10)
        people.append((who, run))
    small, large = people
    try:
        for with_statistics in (False, True):
            if with_statistics:
                await account_db.execute(text("ANALYZE"))
                await account_db.commit()
            for name, use in _uses(SMALL // 10).items():
                usual, asked = [await _asked(engine, *each, use) for each in (small, large)]
                assert len(asked) == len(usual), name
                whole = await read_whole(engine, asked)
                assert not whole & {
                    "annotation_record",
                    "annotation_review_unit",
                    "task_annotation_assignment",
                }, name
    finally:
        await clear_large_review(account_db, engine, large[1].run_id)
