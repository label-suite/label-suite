"""The numbers of a whole task do not cost more than the run they are of (reviewer-list-summary D4,
D5; spec review-task-summary "大任務的摘要在時間上限內").

The seconds are measured by ``scripts/measure-annotation-reads.mjs``; here is what makes them
possible: every statement goes through the run a few times at most, whatever PostgreSQL knows of it,
and through the exclusions of other tasks once, never once for each unit.
"""

import re
import uuid
from collections.abc import Awaitable, Callable, Collection, Mapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.annotation_list import ok_data
from tests.support.browser import Browser
from tests.support.query_plans import LARGE, Asked, asked_of, run_walked_per_row, visits_of
from tests.support.review_list import ZONE
from tests.support.review_list import ask as ask_list
from tests.support.review_run_volume import LargeReview, add_large_review
from tests.support.review_summary import NEXT, SUMMARY, UNSUBMITTED, ask
from tests.support.review_workspace import FRAME, UNITS, call
from tests.support.task_list import sign_in, user_id_of

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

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
) -> list[tuple[Any, ...]]:
    """Return the statements that look at more than ``most`` rows, by both kinds of plan.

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
            if seen > most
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
    # PostgreSQL likes to read a table as small as this whole, also when it is asked for each unit.
    "a hundred and fifty slots of another task": ({"open_items": LEFT}, 150),
    "six thousand slots of another task": ({"open_items": LEFT}, 6 * ITEMS),
}


def _most_exclusions(statement: str, stored: int) -> int:
    """Return how many exclusions a statement may look at.

    Each place in it that asks for them may go through all of them once, or look one up for each
    unit and each slot: never through all of them for each.
    """
    places = re.findall(r"(?:FROM|JOIN) task_annotation_exclusion\b", statement)
    return len(places) * max(2 * ITEMS, stored)


async def _workspace(browser: Browser, run: LargeReview) -> dict[str, Any]:
    ok_data(await call(browser, run.task_id, FRAME, runType=run.run_type))
    return ok_data(await call(browser, run.task_id, UNITS, runType=run.run_type, limit=LEFT))


def _listed(**params: Any) -> Read:
    async def read(browser: Browser, run: LargeReview) -> dict[str, Any]:
        found = {"runType": run.run_type, "limit": LEFT, "timeZone": ZONE, **params}
        return ok_data(await ask_list(browser, run.task_id, **found))

    return read


OF_A_REVIEWER: Mapping[str, Read] = {
    **READS,
    "his list": _listed(),
    "his list, a state": _listed(state="pending"),
    "his list, a code": _listed(search="#"),
    "his list, a word": _listed(search="text"),
    "his workspace": _workspace,
}
"""Whatever a reviewer reads that counts or lists units."""


@pytest.mark.parametrize("case", EXCLUDED)
async def test_exclusions_are_only_looked_up_for_the_run(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, case: str
) -> None:
    """Scenario: 被排除的很多時仍在上限內, by the rows and not the seconds.

    That one goes through those of other tasks once is a known limit (system-design §花多少).
    """
    engine: AsyncEngine = app.state.engine
    how, elsewhere = EXCLUDED[case]
    if engine.dialect.name == "postgresql":
        # What another test left behind makes the table larger than its rows, and hides the fault.
        async with engine.connect() as conn:
            alone = await conn.execution_options(isolation_level="AUTOCOMMIT")
            await alone.execute(text("VACUUM task_annotation_exclusion"))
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
    stored = elsewhere + 2 * how.get("excluded", 0)  # Its own and those of the run before.
    over = {}
    for name, read in OF_A_REVIEWER.items():
        with asked_of(engine.sync_engine) as asked:
            await read(who, run)
        # The slots of the other task may be read with a small table; its exclusions may not.
        over[name] = await _over(engine, asked, PASSES * ITEMS + elsewhere, LARGE - EXCLUSIONS)
        for each in asked:
            most = _most_exclusions(each[0], stored)
            over[name] += await _over(engine, [each], most, EXCLUSIONS)
    assert over == {name: [] for name in OF_A_REVIEWER}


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
