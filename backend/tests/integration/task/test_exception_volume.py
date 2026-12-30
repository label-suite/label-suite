"""Resolving an exception does not cost more in a larger run (spec exception-pool
"很多例外時仍在時間上限內"; final-exceptions system-design §花多少).

Two runs with the same exceptions, some of them resolved, among few units and among many. The
seconds are measured by ``scripts/measure-annotation-reads.mjs``; here is what makes them possible:
reading an item and resolving it look at the same rows, the list grows with what was left to the
leader alone, and nothing reads a table again for each row of another. PostgreSQL is asked in the
four moments there are, with the plans made for the values and with the ones it may keep.
"""

import uuid
from collections.abc import Awaitable, Callable, Collection, Mapping
from dataclasses import dataclass, replace
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.repository.rulings import RulingCounts
from tests.factories.tasks import add_membership
from tests.support.annotation_list import ok_data
from tests.support.browser import Browser
from tests.support.exception_probe import resolve_once
from tests.support.exceptions import FRAME, ITEM, ITEMS, RESOLUTION, call, resolution_body
from tests.support.large_rulings import MANY, RESOLVED_FROM, Rulings
from tests.support.publications import overview_path as task_overview_path
from tests.support.query_plans import (
    LARGE,
    Asked,
    asked_around_commit,
    asked_of,
    run_walked_per_row,
    scanned_per_row,
    visits_of,
)
from tests.support.review_cases import load_review
from tests.support.review_run_volume import LargeReview, add_large_review, clear_large_review
from tests.support.task_list import sign_in, user_id_of
from tests.support.task_members import overview_path
from tests.support.volume_cases import CASES

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

RESOLVED = 40
LEFT = RESOLVED_FROM + RESOLVED
"""How many units an arbiter took neither side of; the last of them are resolved."""
FEW, MORE, MOST = LEFT + 20, 4_000, 200_000
SPARE = 10
"""Two plans that are as good differ by a row or two."""
PASSES = 3 * 2
"""As in ``test_arbitration_volume.py``: three times the run, and the other small run beside it."""
TABLES = LARGE | {
    "annotation_arbitration_vote",
    "annotation_exception_resolution",
    "annotation_final_answer",
    "annotation_review_submission_revision",
}


@dataclass(frozen=True)
class _Run:
    """A run and the project leader who reads it."""

    who: Browser
    run: LargeReview

    async def ask(self, operation: str, **how: Any) -> Any:
        """Send an operation, which has to succeed; return its ``data``."""
        how = {"runType": self.run.run_type} | how
        return ok_data(await call(self.who, self.run.task_id, operation, **how))


async def _another(
    client: httpx.AsyncClient, db: AsyncSession, items: int, *, trial: bool = False, **how: Any
) -> _Run:
    """Return a run of its own whose first units were left to its leader."""
    email = f"{uuid.uuid4().hex}@example.com"
    who = await sign_in(client, db, email)
    user_id = await user_id_of(db, email)
    rulings = Rulings(left=LEFT, resolved=RESOLVED, idle=True)
    shape: dict[str, Any] = {"disputed": LEFT, "rulings": rulings} | how
    run = await add_large_review(db, user_id, items=items, reviewers=10, trial=trial, **shape)
    await add_membership(db, task_id=run.task_id, user_id=user_id, task_role="project_leader")
    await db.commit()
    return _Run(who, run)


async def _counted(db: AsyncSession) -> None:
    """Let PostgreSQL look at everything that is there."""
    await db.execute(text("ANALYZE"))
    await db.commit()


type Read = Callable[[_Run], Awaitable[object]]


async def _first(each: _Run) -> str:
    item: str = (await each.ask(FRAME))["firstId"]
    return item


async def _last_page(each: _Run) -> None:
    page = await each.ask(ITEMS, limit=50, offset=RESOLVED_FROM - 50)
    assert (page["total"], len(page["items"])) == (RESOLVED_FROM, 50)


READS: Mapping[str, Read] = {
    "frame": _first,
    "first page": lambda each: each.ask(ITEMS, limit=50),
    "last page": _last_page,
}
"""What goes through everything that was left to the leader."""
OF_THE_RUN: Mapping[str, Read] = {
    "the members and the pools": lambda each: each.who.request(
        "GET", overview_path(each.run.task_id)
    ),
    "the task": lambda each: each.who.request("GET", task_overview_path(each.run.task_id)),
}
"""What counts the run, and may go through it a few times."""


async def _asked(engine: AsyncEngine, read: Read, each: _Run) -> list[Asked]:
    with asked_of(engine.sync_engine) as asked:
        await read(each)
    return list(asked)


@dataclass(frozen=True)
class _Cost:
    """What a run was asked, by what was done."""

    alike: Mapping[str, list[Asked]]
    counting: Mapping[str, list[Asked]]


async def _use(engine: AsyncEngine, each: _Run) -> _Cost:
    """Read everything as the leader and resolve one exception."""
    alike = {name: await _asked(engine, read, each) for name, read in READS.items()}
    item = await _first(each)
    alike["item"] = await _asked(engine, lambda one: one.ask(ITEM, item=item), each)
    counting = {name: await _asked(engine, read, each) for name, read in OF_THE_RUN.items()}
    with asked_around_commit(engine.sync_engine) as (checked, following):
        sent = await each.ask(RESOLUTION, item=item, content=resolution_body("reviewer"))
    assert sent["pendingCount"] == RESOLVED_FROM - 1
    return _Cost(alike | {"resolve": checked, "go on": following}, counting)


async def _walked(engine: AsyncEngine, cost: _Cost) -> list[str]:
    """Return the statements for which SQLite goes through the run, or anything else from end to
    end, again for each row."""
    if engine.dialect.name != "sqlite":
        return []
    every = [
        each for some in (cost.alike, cost.counting) for asked in some.values() for each in asked
    ]
    async with engine.connect() as conn:
        return [
            each[0]
            for each in every
            if await conn.run_sync(run_walked_per_row, each)
            or await conn.run_sync(scanned_per_row, each, TABLES)
        ]


PAGES = ("first page", "last page")
"""What may read a small table whole, once; the others may not look at a row more among many units.
Of the answers, the largest there is, a page never looks at more than its own."""
COUNTS = 2
"""The statements that count the slots and the units of a dry run, to see whether it is over."""


async def _grown(
    engine: AsyncEngine, few: _Cost, many: _Cost, tables: Collection[str] = TABLES
) -> dict[tuple[str, bool], list[tuple[float, float]]]:
    """Return which statements looked at more rows among many units: both numbers of each."""
    found = {}
    for name, asked in many.alike.items():
        for generic in (False, True):
            before, after = [
                await visits_of(engine, each, generic=generic, tables=tables)
                for each in (few.alike[name], asked)
            ]
            pairs = zip(before, after, strict=True)
            grown = [(least, seen) for least, seen in pairs if seen > least + SPARE]
            if grown:
                found[name, generic] = grown
    return found


async def _nothing(_client: httpx.AsyncClient, _db: AsyncSession) -> None:
    """PostgreSQL knows of nothing, as in a database that was just made."""


async def _others_resolve_a_lot(client: httpx.AsyncClient, db: AsyncSession) -> None:
    """Another task has as many votes, resolutions and final answers as units."""
    left = Rulings(left=MORE, resolved=MORE - RESOLVED_FROM)
    await _another(client, db, MORE, disputed=MORE, rulings=left)
    await _counted(db)


type Prepare = Callable[[httpx.AsyncClient, AsyncSession], Awaitable[None]]
SITUATIONS: Mapping[str, tuple[Prepare, bool]] = {
    "no statistics": (_nothing, False),
    "a few resolutions": (_nothing, True),
    "another task with many": (_others_resolve_a_lot, True),
}
"""What PostgreSQL knows; whether it looks again after the runs were written. The fourth moment, the
plans it may keep, is asked for in each of them."""


@pytest.mark.parametrize("trial", [False, True], ids=["official run", "dry run"])
@pytest.mark.parametrize("situation", SITUATIONS)
async def test_the_other_units_of_a_run_cost_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, situation: str, trial: bool
) -> None:
    """Scenario: 無關的單位變多時不多查例外."""
    engine: AsyncEngine = app.state.engine
    prepare, is_counted = SITUATIONS[situation]
    await prepare(client, account_db)
    runs = [await _another(client, account_db, items, trial=trial) for items in (FEW, MORE)]
    if is_counted:
        await _counted(account_db)

    few, many = [await _use(engine, each) for each in runs]

    for some, others in ((few.alike, many.alike), (few.counting, many.counting)):
        assert {name: len(asked) for name, asked in some.items()} == {
            name: len(asked) for name, asked in others.items()
        }
    grown = await _grown(engine, few, many)
    counts = [len(each) for (name, _), each in grown.items() if name == "resolve"]
    assert all(each <= (COUNTS if trial else 0) for each in counts), grown
    assert {name for name, _ in grown} <= {"resolve", *PAGES}, grown
    answers = await _grown(engine, few, many, {"annotation_record"})
    assert {name for name, _ in answers} <= ({"resolve"} if trial else set()), answers
    for asked in (*many.alike.values(), *many.counting.values()):
        for generic in (False, True):
            visits = await visits_of(engine, asked, generic=generic, tables=TABLES)
            assert max(visits, default=0) <= PASSES * MORE
    assert await _walked(engine, many) == []


async def test_the_resolutions_of_other_tasks_are_not_looked_at(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The counts go by the run: what is left is counted from the resolutions of this run alone,
    which ``(run_id, vote_id)`` finds. A plan made without the values takes this run for half of
    everything there is and reads so small a table whole; ``resolve-elsewhere`` is measured for
    that."""
    engine: AsyncEngine = app.state.engine
    await _others_resolve_a_lot(client, account_db)
    each = await _another(client, account_db, FEW)
    await _counted(account_db)
    with asked_of(engine.sync_engine) as counted:
        async with AsyncSession(engine) as db:
            left = await RulingCounts(db).open_exceptions([each.run.run_id])
    assert left == RESOLVED_FROM

    seen = await visits_of(engine, counted, tables={"annotation_exception_resolution"})
    assert all(rows <= RESOLVED + SPARE for rows in seen), seen


async def test_a_resolution_costs_the_same_among_two_hundred_thousand(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 無關的單位變多時不多查例外, with as many as there may be."""
    engine: AsyncEngine = app.state.engine
    small = await _another(client, account_db, FEW)
    large = await _another(client, account_db, MOST)
    try:
        await _counted(account_db)
        few, many = [await _use(engine, each) for each in (small, large)]

        grown = await _grown(engine, few, many)
        assert {name for name, _ in grown} <= set(PAGES), grown
        assert all(seen <= MOST // 10 for each in grown.values() for _, seen in each), grown
        assert await _walked(engine, many) == []
    finally:
        await clear_large_review(account_db, engine, large.run.run_id)


async def test_the_probe_of_the_locks_resolves_an_exception(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """The one number the script cannot take from outside, in both stages."""
    for trial in (False, True):
        each = await _another(client, account_db, FEW, trial=trial)
        for _ in range(2):
            assert (await resolve_once(migrated_engine, each.run.task_id))["locks held"] > 0


async def test_the_loaded_exceptions_are_those_the_script_expects(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """What is measured is real: the numbers are those of the case, only smaller, and an answer of
    his own resolves 500 items at once."""
    email = "measured@example.com"
    who = await sign_in(client, account_db, email)
    small = Rulings(left=LEFT, many=2, idle=True, resolved=RESOLVED)
    case = replace(CASES["resolve"], items=LEFT + 10, disputed=LEFT, rulings=small)
    task_id, *_, large, _ = await load_review(account_db, case, await user_id_of(account_db, email))
    run: dict[str, Any] = {"runType": "official_run"}

    page = ok_data(await call(who, task_id, ITEMS, limit=100, **run))
    [item] = [each for each in page["items"] if each["unitId"] == large][:1]
    told = ok_data(await call(who, task_id, ITEM, item=item["exceptionId"], **run))
    first = told["answer"][0]["value"]["spans"][0]
    own = {"value": {"spans": [first]}, "bypassed": False}
    body = resolution_body("custom", 0, customAnswer=own)
    sent = ok_data(
        await call(who, task_id, RESOLUTION, item=item["exceptionId"], content=body, **run)
    )

    assert page["total"] == LEFT - 2 + 2 * MANY - RESOLVED
    assert len(told["items"]) == MANY
    assert sent["pendingCount"] == page["total"] - MANY
    # A large unit stands on the first page, behind small ones, which the script counts on.
    assert page["items"][0]["unitId"] != large


async def test_a_page_of_large_units_has_one_exception_each(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    email = "measured@example.com"
    who = await sign_in(client, account_db, email)
    wide = Rulings(left=60, many=5, idle=True, one_left=True)
    case = replace(CASES["resolve-wide"], items=70, disputed=60, rulings=wide)
    task_id, *_ = await load_review(account_db, case, await user_id_of(account_db, email))

    page = ok_data(await call(who, task_id, ITEMS, limit=5, offset=40, runType="official_run"))

    assert page["total"] == 60
    assert len({each["unitId"] for each in page["items"]}) == 5
    told = ok_data(
        await call(who, task_id, ITEM, item=page["items"][0]["exceptionId"], runType="official_run")
    )
    assert [each["outcome"] for each in told["items"]] == ["pending"] + ["annotator"] * (MANY - 1)
