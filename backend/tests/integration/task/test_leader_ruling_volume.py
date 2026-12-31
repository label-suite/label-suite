"""Ruling as the project leader does not cost more in a larger run (spec leader-rulings
"很多爭議時仍在時間上限內"; leader-rulings system-design §花多少).

Two runs with the same units in dispute among few units and among many. The seconds are measured by
``scripts/measure-annotation-reads.mjs``; here is what makes them possible: reading a unit and
ruling on it look at the same rows, the list grows with what is in dispute alone, and nothing reads
a table again for each row of another. PostgreSQL is asked in the four moments there are, with the
plans made for the values and with the ones it may keep; and both when nobody arbitrates and with
two arbiters who are compared with every unit.
"""

import uuid
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, replace
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.factories.tasks import add_membership
from tests.support.annotation_list import ok_data
from tests.support.arbitration import arbitration_body, ruled
from tests.support.browser import Browser
from tests.support.large_rulings import MANY, Rulings
from tests.support.leader_ruling_probe import rule_once
from tests.support.leader_rulings import POOL, RULE, RULINGS, UNIT, call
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
from tests.support.volume_cases import CASES

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

OPEN = 40
"""How many units wait for the project leader."""
FEW, MORE, MOST = OPEN + 20, 4_000, 200_000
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
NOBODY, PARTIES = Rulings(idle=True, nobody=True), Rulings(idle=True, parties=True)


@dataclass(frozen=True)
class _Run:
    """A run and the project leader who reads it."""

    who: Browser
    run: LargeReview

    async def ask(self, operation: str, **how: Any) -> Any:
        """Send an operation, which has to succeed; return its ``data``."""
        how = {"runType": self.run.run_type} | how
        return ok_data(await call(self.who, self.run.task_id, operation, **how))


async def _another(client: httpx.AsyncClient, db: AsyncSession, items: int, **how: Any) -> _Run:
    """Return a run of its own whose first units wait for its leader."""
    email = f"{uuid.uuid4().hex}@example.com"
    who = await sign_in(client, db, email)
    user_id = await user_id_of(db, email)
    shape: dict[str, Any] = {"disputed": OPEN, "rulings": NOBODY} | how
    run = await add_large_review(db, user_id, items=items, reviewers=10, **shape)
    await add_membership(db, task_id=run.task_id, user_id=user_id, task_role="project_leader")
    await db.commit()
    return _Run(who, run)


async def _counted(db: AsyncSession) -> None:
    """Let PostgreSQL look at everything that is there."""
    await db.execute(text("ANALYZE"))
    await db.commit()


type Read = Callable[[_Run], Awaitable[object]]


async def _last_page(each: _Run) -> None:
    page = await each.ask(RULINGS, limit=20, offset=OPEN - 20)
    assert (page["total"], len(page["items"])) == (OPEN, 20)


READS: Mapping[str, Read] = {
    "first page": lambda each: each.ask(RULINGS, limit=20),
    "last page": _last_page,
    "the pool": lambda each: each.ask(POOL, limit=20),
}
"""What goes through everything that is in dispute."""
PAGES = tuple(READS)


async def _asked(engine: AsyncEngine, read: Read, each: _Run) -> list[Asked]:
    with asked_of(engine.sync_engine) as asked:
        await read(each)
    return list(asked)


async def _use(engine: AsyncEngine, each: _Run) -> dict[str, list[Asked]]:
    """Read everything as the leader and rule on one unit; return what was asked, by its name."""
    alike = {name: await _asked(engine, read, each) for name, read in READS.items()}
    unit = (await each.ask(RULINGS, limit=1))["items"][0]["unitId"]
    alike["unit"] = await _asked(engine, lambda one: one.ask(UNIT, unit=unit), each)
    with asked_around_commit(engine.sync_engine) as (checked, _):
        sent = await each.ask(RULE, unit=unit, content=arbitration_body([ruled()]))
    assert sent == {"state": "finalized", "exceptionCount": 0}
    return alike | {"rule": checked}


async def _walked(engine: AsyncEngine, cost: Mapping[str, list[Asked]]) -> list[str]:
    """Return the statements for which SQLite goes through the run, or anything else from end to
    end, again for each row."""
    if engine.dialect.name != "sqlite":
        return []
    async with engine.connect() as conn:
        return [
            each[0]
            for asked in cost.values()
            for each in asked
            if await conn.run_sync(run_walked_per_row, each)
            or await conn.run_sync(scanned_per_row, each, TABLES)
        ]


COUNTS = 2
"""The statements that count the slots and the units of a dry run, to see whether it is over."""


async def _grown(
    engine: AsyncEngine, few: Mapping[str, list[Asked]], many: Mapping[str, list[Asked]]
) -> dict[tuple[str, bool], list[tuple[float, float]]]:
    """Return which statements looked at more rows among many units: both numbers of each."""
    found = {}
    for name, asked in many.items():
        for generic in (False, True):
            before, after = [
                await visits_of(engine, each, generic=generic, tables=TABLES)
                for each in (few[name], asked)
            ]
            pairs = zip(before, after, strict=True)
            grown = [(least, seen) for least, seen in pairs if seen > least + SPARE]
            if grown:
                found[name, generic] = grown
    return found


async def _nothing(_client: httpx.AsyncClient, _db: AsyncSession) -> None:
    """PostgreSQL knows of nothing, as in a database that was just made."""


async def _others_ruled_a_lot(client: httpx.AsyncClient, db: AsyncSession) -> None:
    """Another task has as many votes and final answers as units."""
    await _another(client, db, MORE, disputed=MORE, rulings=Rulings(left=MORE))
    await _counted(db)


type Prepare = Callable[[httpx.AsyncClient, AsyncSession], Awaitable[None]]
SITUATIONS: Mapping[str, tuple[Prepare, bool]] = {
    "no statistics": (_nothing, False),
    "a few units in dispute": (_nothing, True),
    "another task with many votes": (_others_ruled_a_lot, True),
}
"""What PostgreSQL knows; whether it looks again after the runs were written. The fourth moment, the
plans it may keep, is asked for in each of them."""


@pytest.mark.parametrize(
    ("trial", "rulings"),
    [(False, NOBODY), (True, NOBODY), (False, PARTIES)],
    ids=["official run", "dry run", "two arbiters"],
)
@pytest.mark.parametrize("situation", SITUATIONS)
async def test_the_other_units_of_a_run_cost_nothing(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    situation: str,
    *,
    trial: bool,
    rulings: Rulings,
) -> None:
    """Scenario: 無關的單位變多時不多查裁定."""
    engine: AsyncEngine = app.state.engine
    prepare, is_counted = SITUATIONS[situation]
    await prepare(client, account_db)
    runs = [
        await _another(client, account_db, items, trial=trial, rulings=rulings)
        for items in (FEW, MORE)
    ]
    if is_counted:
        await _counted(account_db)

    few, many = [await _use(engine, each) for each in runs]

    assert {name: len(asked) for name, asked in few.items()} == {
        name: len(asked) for name, asked in many.items()
    }
    grown = await _grown(engine, few, many)
    counts = [len(each) for (name, _), each in grown.items() if name == "rule"]
    assert all(each <= (COUNTS if trial else 0) for each in counts), grown
    # The list goes through the units of the run once to find those in dispute.
    assert {name for name, _ in grown} <= {"rule", *PAGES}, grown
    for asked in many.values():
        for generic in (False, True):
            visits = await visits_of(engine, asked, generic=generic, tables=TABLES)
            assert max(visits, default=0) <= PASSES * MORE
    assert await _walked(engine, many) == []


async def test_a_ruling_costs_the_same_among_two_hundred_thousand(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The same scenario, with as many units as there may be."""
    engine: AsyncEngine = app.state.engine
    small = await _another(client, account_db, FEW)
    large = await _another(client, account_db, MOST)
    try:
        await _counted(account_db)
        few, many = [await _use(engine, each) for each in (small, large)]

        grown = await _grown(engine, few, many)
        assert {name for name, _ in grown} <= set(PAGES), grown
        assert all(seen <= 2 * MOST for each in grown.values() for _, seen in each), grown
        assert await _walked(engine, many) == []
    finally:
        await clear_large_review(account_db, engine, large.run.run_id)


async def test_the_probe_of_the_locks_rules_on_a_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """The one number the script cannot take from outside, in both stages."""
    for trial in (False, True):
        each = await _another(client, account_db, FEW, trial=trial)
        for _ in range(2):
            assert (await rule_once(migrated_engine, each.run.task_id))["locks held"] > 0


@pytest.mark.parametrize("name", ["leader", "leader-two"])
async def test_the_loaded_units_are_those_the_script_expects(
    client: httpx.AsyncClient, account_db: AsyncSession, name: str
) -> None:
    """What is measured is real: the numbers are those of the case, only smaller, and a large unit
    has 500 items."""
    email = "measured@example.com"
    who = await sign_in(client, account_db, email)
    case = replace(CASES[name], items=OPEN + 50, disputed=OPEN + 20)
    assert case.rulings is not None and case.rulings.many == 6
    task_id, small, _, _, *large = await load_review(
        account_db, case, await user_id_of(account_db, email)
    )
    run: dict[str, Any] = {"runType": "official_run"}

    page = ok_data(await call(who, task_id, RULINGS, limit=100, **run))
    items = {each["unitId"]: each["itemCount"] for each in page["items"]}
    told = [ok_data(await call(who, task_id, UNIT, unit=unit, **run)) for unit in (small, large[0])]

    assert page["total"] == OPEN + 20
    assert page["opening"] == ("no_arbiter" if name == "leader" else "arbiters_involved")
    assert [items[unit] for unit in (small, *large)] == [1, *[MANY] * 6]
    assert [len(each["arbitration"]["items"]) for each in told] == [1, MANY]
    # A large unit does not stand first: the script rules on the first small one of a page.
    assert page["items"][0]["unitId"] not in large


async def test_the_loaded_pool_is_what_the_script_expects(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    email = "measured@example.com"
    who = await sign_in(client, account_db, email)
    left = Rulings(left=OPEN + 20, many=2, idle=True)
    case = replace(CASES["leader-pool"], items=OPEN + 50, disputed=OPEN + 20, rulings=left)
    task_id, *_ = await load_review(account_db, case, await user_id_of(account_db, email))

    page = ok_data(await call(who, task_id, POOL, limit=100, runType="official_run"))

    assert page["total"] == OPEN + 18 + 2 * MANY
    assert {each["ruledAs"] for each in page["items"]} == {"arbiter"}
