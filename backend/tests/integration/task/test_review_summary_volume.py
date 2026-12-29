"""The numbers of a whole task do not cost more than the run they are of (reviewer-list-summary D4,
D5; spec review-task-summary "大任務的摘要在時間上限內").

The seconds are measured by ``scripts/measure-annotation-reads.mjs``; here is what makes them
possible: every statement goes through the run a few times at most, whatever PostgreSQL knows of it,
and the exclusions of other tasks are not read at all.
"""

import uuid
from collections.abc import Awaitable, Callable, Collection, Mapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.repository import RunProgressRepository
from tests.support.annotation_list import ok_data
from tests.support.browser import Browser
from tests.support.query_plans import LARGE, Asked, asked_of, run_walked_per_row, visits_of
from tests.support.review_run_volume import LargeReview, add_large_review
from tests.support.review_summary import NEXT, SUMMARY, UNSUBMITTED, ask
from tests.support.task_list import sign_in, user_id_of

pytestmark = pytest.mark.integration

ITEMS = 1_000
LEFT = 20
PASSES = 3 * 2
"""How often a statement may look at the rows of the run: three times, and as often at those of the
other run that PostgreSQL has its statistics from, because it reads a small table whole (as in
``test_run_progress_volume.py``). Once per item would be a thousand times."""

type Read = Callable[[Browser, LargeReview], Awaitable[dict[str, Any]]]


def _read(operation: str, **params: Any) -> Read:
    async def read(browser: Browser, run: LargeReview) -> dict[str, Any]:
        response = await ask(browser, run.task_id, operation, runType=run.run_type, **params)
        return ok_data(response)

    return read


READS: Mapping[str, Read] = {
    "the summary": _read(SUMMARY),
    "the first entries": _read(UNSUBMITTED, limit=LEFT),
    "the last entries": _read(UNSUBMITTED, limit=LEFT, offset=ITEMS - LEFT),
    "the last entries of a run almost done": _read(UNSUBMITTED, limit=LEFT, offset=LEFT - 1),
    "the next unit": _read(NEXT),
}
MOMENTS: Mapping[str, Callable[[int], dict[str, int]]] = {
    "nothing submitted": lambda _: {"open_items": ITEMS},
    "all but twenty": lambda _: {"open_items": LEFT},
    "all finalized": lambda per_item: {"settled": ITEMS * per_item},
}


async def _another(
    client: httpx.AsyncClient, db: AsyncSession, name: str, **how: Any
) -> tuple[Browser, LargeReview]:
    """Return a reviewer of a run of his own."""
    who = await sign_in(client, db, f"{name}@example.com")
    user = await user_id_of(db, f"{name}@example.com")
    return who, await add_large_review(db, user, **({"items": ITEMS, "reviewers": 10} | how))


EXCLUSIONS = frozenset({"task_annotation_exclusion"})


async def _over(
    engine: AsyncEngine,
    asked: list[Asked],
    most: int,
    tables: Collection[str] = LARGE,
    *,
    kept: Mapping[str, int] | None = None,
) -> list[tuple[Any, ...]]:
    """Return the statements that look at more than ``most`` rows, by both kinds of plan.

    ``kept`` has a limit of its own for single statements, by their text. It holds for the plan
    made without the values alone; by the other one ``most`` counts for them as well.

    SQLite does not count rows: there it is any that goes through a run again for each row.
    """
    if engine.dialect.name == "sqlite":
        async with engine.connect() as conn:
            walked = [(await conn.run_sync(run_walked_per_row, each), each[0]) for each in asked]
        return [each for each in walked if each[0]]
    found: list[tuple[Any, ...]] = []
    for generic in (False, True):
        visits = await visits_of(engine, asked, generic=generic, tables=tables)
        found += [
            (generic, seen, each[0][:300])
            for seen, each in zip(visits, asked, strict=True)
            if seen > ((kept or {}).get(each[0], most) if generic else most)
        ]
    return found


@pytest.mark.parametrize("per_item", [1, 3], ids=["official run", "dry run"])
@pytest.mark.parametrize("moment", MOMENTS)
async def test_a_run_the_statistics_do_not_know_is_gone_through_a_few_times(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    moment: str,
    per_item: int,
) -> None:
    """Scenario: 一般與通用的計畫都不走很多遍, at the three moments of a run."""
    engine: AsyncEngine = app.state.engine
    how = {"per_item": per_item, "trial": per_item > 1, **MOMENTS[moment](per_item)}
    await _another(client, account_db, "before", **how)
    await account_db.execute(text("ANALYZE"))
    await account_db.commit()
    who, run = await _another(client, account_db, "after", **how)

    told = await READS["the summary"](who, run)
    left = how.get("open_items", 0)
    assert (told["itemCount"], told["unsubmittedItemCount"]) == (ITEMS, left)
    assert told["unitCount"] == (ITEMS - left) * per_item
    assert told["isCompleted"] is (moment == "all finalized")
    over = {}
    for name, read in READS.items():
        with asked_of(engine.sync_engine) as asked:
            await read(who, run)
        assert asked
        over[name] = await _over(engine, asked, PASSES * ITEMS * per_item)
    assert over == {name: [] for name in READS}


EXCLUDED: Mapping[str, tuple[dict[str, int], int]] = {
    "half of its own items": ({"excluded": ITEMS // 2, "open_items": LEFT}, 0),
    "six thousand slots of another task": ({"open_items": LEFT}, 6 * ITEMS),
}


@pytest.mark.parametrize("case", EXCLUDED)
async def test_exclusions_are_only_looked_up_for_the_run(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, case: str
) -> None:
    """Scenario: 被排除的很多時仍在上限內, by the rows and not the seconds.

    One statement may do more, which is a known limit: by the plan made without the values
    ``slot_counts`` may go through the exclusions of every task once. That took 0.1 s among
    600,000 of them (system-design §花多少).
    """
    engine: AsyncEngine = app.state.engine
    how, elsewhere = EXCLUDED[case]
    if elsewhere:
        gone = {"items": elsewhere, "excluded": elsewhere, "open_items": elsewhere}
        await _another(client, account_db, "elsewhere", **gone)
    await _another(client, account_db, "before", **how)
    await account_db.execute(text("ANALYZE"))
    await account_db.commit()
    who, run = await _another(client, account_db, "after", **how)

    told = await READS["the summary"](who, run)
    assert (told["itemCount"], told["unsubmittedItemCount"]) == (ITEMS, LEFT)
    assert told["unitCount"] == ITEMS - LEFT - how.get("excluded", 0)
    async with AsyncSession(engine) as db:
        with asked_of(engine.sync_engine) as asked:
            await RunProgressRepository(db).slot_counts(run.task_id, run.run_id)
    [(slot_counts, _)] = asked
    once = {slot_counts: max(ITEMS, elsewhere)}
    over = {}
    for name, read in READS.items():
        with asked_of(engine.sync_engine) as asked:
            await read(who, run)
        assert (slot_counts in [each[0] for each in asked]) is (name == "the summary")
        # The slots of the other task may be read with a small table; its exclusions may not.
        over[name] = await _over(engine, asked, PASSES * ITEMS + elsewhere, LARGE - EXCLUSIONS)
        over[name] += await _over(engine, asked, ITEMS, EXCLUSIONS, kept=once)
    assert over == {name: [] for name in READS}


async def test_the_statements_are_as_many_in_a_larger_run(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The run of 200,000 items is measured; here that no statement comes for an item more."""
    engine: AsyncEngine = app.state.engine
    asked_for = []
    for items in (2 * LEFT, ITEMS):
        who, run = await _another(
            client, account_db, uuid.uuid4().hex, items=items, open_items=LEFT
        )
        counts = {}
        for name, read in READS.items():
            with asked_of(engine.sync_engine) as asked:
                await read(who, run)
            counts[name] = len(asked)
        asked_for.append(counts)

    assert asked_for[0] == asked_for[1]
