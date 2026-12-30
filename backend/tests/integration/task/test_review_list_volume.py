"""A reviewer's list does not cost more for what others have (reviewer-list-rows D7).

Covers "統計還不認得的執行不會每一個單位走一遍" of the spec review-unit-list. The seconds are
measured by hand with ``scripts/measure-annotation-reads.mjs``; here is what makes them possible.
"""

from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import DatabaseSettings
from app.core.db import create_engine
from app.modules.task.models import AnnotationReviewUnit, TaskAnnotationAssignment
from tests.conftest import migrate_to_head
from tests.support.annotation_list import ok_data
from tests.support.browser import Browser
from tests.support.query_plans import Asked, asked_of, read_whole, run_walked_per_row, visits_of
from tests.support.review_list import ITEM, ZONE, ask
from tests.support.review_run_volume import LargeReview, add_large_review, clear_large_review
from tests.support.task_list import sign_in, user_id_of

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

SMALL, LARGE = 20, 200_000
UNKNOWN = 1_000
PASSES = 3
"""How often a statement may go through a run; once per unit would be 100 times and more."""
KEPT_PLAN = 5
"""The same for a plan made without the values, which may read each part of an arbiter's share
twice from end to end."""

type Use = Callable[[Browser, LargeReview], Awaitable[Any]]


def _page(**params: Any) -> Use:
    async def use(browser: Browser, run: LargeReview) -> Any:
        return ok_data(await ask(browser, run.task_id, runType=run.run_type, **params))

    return use


async def _item(browser: Browser, run: LargeReview) -> Any:
    return ok_data(await ask(browser, run.task_id, ITEM, item=run.item_id, runType=run.run_type))


SEARCHES = ("one word", "one annotator", "a code", "a time")
"""The reads whose own statement begins with ``WITH`` and must not be missing."""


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
    be as good as looking one row up. Neither may be left to it. SQLite does not count rows, so
    there its plans may not go through the run again for a unit.
    """
    engine: AsyncEngine = app.state.engine
    how: dict[str, Any] = {
        "items": UNKNOWN,
        "reviewers": 10,
        "per_item": per_item,
        "disputed": disputed,
    }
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
    over = {}
    for name, use in uses.items():
        asked = await _asked(engine, who, run, use)
        assert name not in SEARCHES or any(each[0].startswith("WITH") for each in asked)
        if engine.dialect.name == "sqlite":
            assert await _walked(engine, asked) == set(), name
            continue
        for generic in (False, True):
            visits = await visits_of(engine, asked, generic=generic)
            assert max(visits) > 0
            for each, (statement, _) in zip(visits, asked, strict=True):
                if each > (KEPT_PLAN if generic else PASSES) * UNKNOWN * per_item:
                    over[name, generic, statement.split()[0], each] = statement[:120]
    assert over == {}


async def _walked(engine: AsyncEngine, asked: list[Asked]) -> set[str]:
    """Return the tables of whose run SQLite would read everything for each row."""
    found: set[str] = set()
    async with engine.connect() as conn:
        for each in asked:
            found |= await conn.run_sync(run_walked_per_row, each)
    return found


@pytest.fixture
async def sqlite(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """An empty SQLite database of its own, whichever one the round is for."""
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "plans.db"))
    await migrate_to_head(engine)
    yield engine
    await engine.dispose()


async def test_the_plans_of_sqlite_show_a_run_that_is_read_for_each_unit(
    sqlite: AsyncEngine,
) -> None:
    """The check above is worth something: a lookup and a join by the run alone are both found."""
    unit, slot = AnnotationReviewUnit, TaskAnnotationAssignment
    all_slots = select(func.count()).where(slot.task_run_id == unit.run_id).correlate(unit)
    whole_key = all_slots.where(slot.dataset_item_id == unit.dataset_item_id)
    joined = select(unit.assignment_id, slot.id).join(slot, slot.task_run_id == unit.run_id)
    with asked_of(sqlite.sync_engine) as asked:
        async with AsyncSession(sqlite) as db:
            await db.execute(select(all_slots.scalar_subquery()).select_from(unit))
            await db.execute(joined)
            await db.execute(select(whole_key.scalar_subquery()).select_from(unit))

    looked_up, in_a_join, by_the_whole_key = [await _walked(sqlite, [each]) for each in asked]

    assert looked_up == {"task_annotation_assignment"}
    # Which of the two is read again is up to the planner.
    assert in_a_join
    assert by_the_whole_key == set()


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
