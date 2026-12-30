"""Ruling on a unit does not cost more in a larger run (spec review-arbitration "很多單位時仲裁仍在
時間上限內"; annotation-arbitration system-design §花多少).

Two runs with the same disputes, the same rulings and one arbiter each, among few units and among
many. The seconds are measured by ``scripts/measure-annotation-reads.mjs``; here is what makes them
possible: opening a unit and ruling on it look at the same rows, and what tells an arbiter where to
go on grows with the units in dispute alone. PostgreSQL is asked with and without statistics, with
the plans it may keep, and with another task full of rulings.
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
from tests.support.arbitration_probe import rule_once
from tests.support.browser import Browser
from tests.support.large_rulings import MANY, Rulings
from tests.support.publications import overview_path as task_overview_path
from tests.support.query_plans import (
    LARGE,
    Asked,
    asked_around_commit,
    asked_of,
    run_walked_per_row,
    visits_of,
)
from tests.support.review_cases import load_review
from tests.support.review_list import ask as ask_list
from tests.support.review_run_volume import LargeReview, add_large_review, clear_large_review
from tests.support.review_summary import NEXT, ask
from tests.support.review_workspace import ARBITRATION, UNIT, UNITS, call
from tests.support.task_list import sign_in, user_id_of
from tests.support.task_members import overview as members_of
from tests.support.task_members import overview_path
from tests.support.volume_cases import CASES

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

DISPUTED, LEFT = 40, 8
FEW, MORE, MOST = 60, 2_000, 200_000
SPARE = 10
"""Two plans that are as good differ by a row or two, and so does the second unit of a run."""
PASSES = 3 * 2
"""As in ``test_review_summary_volume.py``: three times the run, and the other small runs that are
read with it."""
TABLES = LARGE | {
    "annotation_arbitration_vote",
    "annotation_final_answer",
    "annotation_review_submission_revision",
}


@dataclass(frozen=True)
class _Run:
    """A run and the arbiter who reads it; he leads the task as well."""

    who: Browser
    run: LargeReview

    async def get(self, path: str, **params: Any) -> None:
        ok_data(await self.who.request("GET", path, params=params))


async def _another(
    client: httpx.AsyncClient, db: AsyncSession, items: int, *, trial: bool = False, **how: Any
) -> _Run:
    """Return a run of its own with ``DISPUTED`` units in dispute; nothing waits for the arbiter."""
    email = f"{uuid.uuid4().hex}@example.com"
    who = await sign_in(client, db, email)
    user_id = await user_id_of(db, email)
    shape: dict[str, Any] = {"disputed": DISPUTED, "rulings": Rulings(left=LEFT, idle=True)} | how
    run = await add_large_review(db, user_id, items=items, reviewers=10, trial=trial, **shape)
    await add_membership(db, task_id=run.task_id, user_id=user_id, task_role="project_leader")
    await db.commit()
    return _Run(who, run)


async def _counted(db: AsyncSession) -> None:
    """Let PostgreSQL look at everything that is there."""
    await db.execute(text("ANALYZE"))
    await db.commit()


async def _open(each: _Run) -> dict[str, Any]:
    told = ok_data(
        await call(
            each.who, each.run.task_id, UNIT, unit=each.run.unit_id, runType=each.run.run_type
        )
    )
    assert told["branch"] == "arbitration"
    return told


async def _rule(engine: AsyncEngine, each: _Run) -> tuple[list[Asked], list[Asked]]:
    """Rule on the unit; return what was asked up to the commit, and after it."""
    told = await _open(each)
    items = [
        ruled(item["outputType"], item["itemKey"], "neither")
        for item in told["arbitration"]["items"]
    ]
    body = arbitration_body(items, told["reviewRevision"])
    with asked_around_commit(engine.sync_engine) as (checked, following):
        sent = await call(
            *(each.who, each.run.task_id, ARBITRATION),
            unit=each.run.unit_id,
            content=body,
            runType=each.run.run_type,
        )
    assert ok_data(sent)["state"] == "disputed"
    return checked, following


type Read = Callable[[_Run], Awaitable[object]]


async def _next(each: _Run) -> None:
    ok_data(await ask(each.who, each.run.task_id, NEXT, runType=each.run.run_type))


async def _column(each: _Run) -> None:
    ok_data(await call(each.who, each.run.task_id, UNITS, runType=each.run.run_type, limit=50))


async def _list(each: _Run) -> None:
    for state in ({}, {"state": "disputed"}):
        found = ok_data(
            await ask_list(
                each.who, each.run.task_id, runType=each.run.run_type, limit=100, **state
            )
        )
        assert found["total"] == DISPUTED


OF_THE_ARBITER: Mapping[str, Read] = {"next": _next, "column": _column, "list": _list}
"""What grows with the units in dispute."""
OF_THE_RUN: Mapping[str, Read] = {
    "the members and the pools": lambda each: each.get(overview_path(each.run.task_id)),
    "the task": lambda each: each.get(task_overview_path(each.run.task_id)),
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
    """Read everything as the arbiter and rule on one unit."""
    alike = {"open": await _asked(engine, _open, each)}
    alike |= {name: await _asked(engine, read, each) for name, read in OF_THE_ARBITER.items()}
    counting = {name: await _asked(engine, read, each) for name, read in OF_THE_RUN.items()}
    ruling, following = await _rule(engine, each)
    return _Cost(alike | {"rule": ruling, "go on": following}, counting)


async def _walked(engine: AsyncEngine, cost: _Cost) -> list[str]:
    """Return the statements for which SQLite goes through the run again for each row."""
    if engine.dialect.name != "sqlite":
        return []
    every = [
        each for some in (cost.alike, cost.counting) for asked in some.values() for each in asked
    ]
    async with engine.connect() as conn:
        return [each[0] for each in every if await conn.run_sync(run_walked_per_row, each)]


NARROW = ("open", "rule", "next", "go on")
"""What may not look at a row more among many units; the others may read a small table whole."""
COUNTS = 2
"""The statements that count the slots and the units of a dry run, to see whether it is over."""


async def _grown(
    engine: AsyncEngine, few: _Cost, many: _Cost
) -> dict[tuple[str, bool], list[tuple[float, float]]]:
    """Return which statements looked at more rows among many units: both numbers of each."""
    found = {}
    for name, asked in many.alike.items():
        for generic in (False, True):
            before, after = [
                await visits_of(engine, each, generic=generic, tables=TABLES)
                for each in (few.alike[name], asked)
            ]
            pairs = zip(before, after, strict=True)
            grown = [(least, seen) for least, seen in pairs if seen > least + SPARE]
            if grown:
                found[name, generic] = grown
    return found


async def _nothing(_client: httpx.AsyncClient, _db: AsyncSession) -> None:
    """PostgreSQL knows of nothing, as in a database that was just made."""


async def _known_from_before(client: httpx.AsyncClient, db: AsyncSession) -> None:
    """It knows of another run and takes this one to be empty."""
    await _another(client, db, MORE)
    await _counted(db)


async def _others_rule_a_lot(client: httpx.AsyncClient, db: AsyncSession) -> None:
    """Another task has as many votes and final answers as units."""
    how = {"settled": MORE, "disputed": 0, "rulings": Rulings(settled=MORE)}
    await _another(client, db, MORE, **how)
    await _counted(db)


type Prepare = Callable[[httpx.AsyncClient, AsyncSession], Awaitable[None]]
OTHERS_RULE = "another task with many"
SITUATIONS: Mapping[str, tuple[Prepare, bool]] = {
    "no statistics": (_nothing, False),
    "known from before": (_known_from_before, False),
    "a few votes": (_nothing, True),
    OTHERS_RULE: (_others_rule_a_lot, True),
}
"""What PostgreSQL knows; whether it looks again after the runs were written. Each is asked by the
plans made with the values and by the ones it may keep."""


@pytest.mark.parametrize("trial", [False, True], ids=["official run", "dry run"])
@pytest.mark.parametrize("situation", SITUATIONS)
async def test_the_other_units_of_a_run_cost_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, situation: str, trial: bool
) -> None:
    """Scenario: 無關的單位變多時不多查."""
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
    if situation == OTHERS_RULE:
        # Half of everything it knows is ruled on, so it takes half of this run to be as well and
        # reads so small a table whole, once. ``arbitrate-elsewhere`` is measured for that.
        grown = {key: each for key, each in grown.items() if key[0] == "open" or key[1]}
    counts = [len(each) for (name, _), each in grown.items() if name == "rule"]
    assert all(each <= (COUNTS if trial else 0) for each in counts), grown
    assert not {name for name, _ in grown} & {"open", "next", "go on"}, grown
    # The others go through a table of this size once at most, and never once for each unit.
    for asked in (*many.alike.values(), *many.counting.values()):
        for generic in (False, True):
            visits = await visits_of(engine, asked, generic=generic, tables=TABLES)
            assert max(visits, default=0) <= PASSES * MORE
    assert await _walked(engine, many) == []


async def test_a_ruling_costs_the_same_among_two_hundred_thousand(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 無關的單位變多時不多查, with as many as there may be. Now reading a whole table is
    dearer than any index, so nothing an arbiter reads does it any more."""
    engine: AsyncEngine = app.state.engine
    small = await _another(client, account_db, FEW)
    large = await _another(client, account_db, MOST)
    try:
        await _counted(account_db)
        few, many = [await _use(engine, each) for each in (small, large)]

        grown = await _grown(engine, few, many)
        assert not {name for name, _ in grown} & set(NARROW), grown
        assert all(seen <= MOST // 10 for each in grown.values() for _, seen in each), grown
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


async def test_the_loaded_units_are_those_the_script_expects(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """What is measured is real: a unit of 500 items is read, ruled on and read again, and the
    numbers are those of the cases, only smaller."""
    email = "measured@example.com"
    who = await sign_in(client, account_db, email)
    small = Rulings(left=10, many=2, idle=True)
    case = replace(CASES["arbitrate"], items=200, disputed=100, rulings=small)
    task_id, last, *_, large, _ = await load_review(
        account_db, case, await user_id_of(account_db, email)
    )

    async def read(unit: str) -> dict[str, Any]:
        return ok_data(await call(who, uuid.UUID(task_id), UNIT, unit=unit, runType="official_run"))

    told = [await read(unit) for unit in (last, large)]
    following = ok_data(await ask(who, uuid.UUID(task_id), NEXT, runType="official_run"))
    pools = await members_of(who, uuid.UUID(task_id))
    items = [
        ruled(each["outputType"], each["itemKey"], "reviewer")
        for each in told[1]["arbitration"]["items"]
    ]
    body = arbitration_body(items, told[1]["reviewRevision"])
    sent = ok_data(
        await call(
            *(who, uuid.UUID(task_id), ARBITRATION),
            unit=large,
            content=body,
            runType="official_run",
        )
    )

    assert [len(each["arbitration"]["items"]) for each in told] == [1, MANY]
    # Ninety are open and he reviewed nine of them.
    assert following["actionable"]["count"] == 81
    counts = pools["reviewAssignments"]
    assert (counts["disputesPending"], counts["exceptionsPending"]) == (88 + 2 * MANY, 10)
    assert (sent["state"], sent["actionable"]["count"]) == ("finalized", 80)
    card = (await read(large))["finalCard"]
    assert len(card["conflicts"]) == MANY
    assert len(card["results"][0]["value"]["spans"]) == 1
