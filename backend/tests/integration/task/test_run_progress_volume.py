"""Whatever counts a run goes through it once and not once per slot (#1147, #1229).

Covers "很多單位時仍在時間上限內" of the spec review-submission for a dry run, whose every review
looks whether the round is over while the task is locked, and the others who count a run or write
under that lock: the overview, completing the task, an annotator who submits, and a member who is
disabled. A run counts as almost empty until PostgreSQL has looked again, and it may keep a plan
made without the values; SQLite never counts anything. None of them may be left to guess.
"""

import uuid
from collections.abc import Awaitable, Callable, Mapping

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.passwords import PasswordHasher
from app.modules.account.models import User
from app.modules.task.models import TaskMembership, TaskRun, TaskTrialRound
from tests.factories.accounts import PLAIN
from tests.factories.tasks import add_membership
from tests.support.annotation_list import ok_data
from tests.support.annotation_work import WorkRun
from tests.support.annotation_writes import label
from tests.support.browser import Browser
from tests.support.history import add_slot_on
from tests.support.lifecycle import closure, send_closure
from tests.support.publications import ReadyTask, overview_path
from tests.support.query_plans import (
    Asked,
    asked_around_commit,
    asked_of,
    run_walked_per_row,
    scanned_per_row,
    visits_of,
)
from tests.support.review_floor import Annotator, Floor
from tests.support.review_run_volume import LargeReview, add_large_review
from tests.support.review_sending import sender
from tests.support.table_statistics import taken_for_empty
from tests.support.task_list import sign_in, user_id_of
from tests.support.task_members import overview

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

ITEMS = 1_000
MOST = 3 * 2 * (ITEMS + 1)
"""How many rows a statement may look at: slots, records and units once each, and of the other run
PostgreSQL has its statistics from as well, since reading a small table whole costs less. Once per
slot would be a million."""
ONCE = 2 * 2 * (ITEMS + 1)
"""The same where the tables hold this run alone: twice its slots, its answers and no exclusion."""


async def _user_of(db: AsyncSession, member: uuid.UUID) -> User:
    found = await db.scalar(
        select(User)
        .join(TaskMembership, TaskMembership.user_id == User.id)
        .where(TaskMembership.id == member)
    )
    assert found is not None
    return found


async def _browser_of(client: httpx.AsyncClient, db: AsyncSession, member: uuid.UUID) -> Browser:
    """Sign in whoever a membership belongs to."""
    user = await _user_of(db, member)
    user.hashed_password = await PasswordHasher().hash(PLAIN)
    await db.commit()
    browser = Browser(client)
    assert (await browser.sign_in(user.email)).status_code == 201
    return browser


async def _large_floor(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *,
    trial: bool = True,
    settled: int = 0,
    engine: AsyncEngine | None = None,
) -> tuple[Floor, LargeReview]:
    """Return a large run with its project leader, the annotator of one unit and its reviewer.

    PostgreSQL has statistics of another run like it, from before this one; with ``engine`` that one
    is deleted and PostgreSQL takes the tables to be empty.
    """
    if db.get_bind().dialect.name == "postgresql":
        await sign_in(client, db, "before@example.com")
        before = await user_id_of(db, "before@example.com")
        await add_large_review(db, before, items=ITEMS, reviewers=10, trial=trial)
        await db.execute(text("ANALYZE"))
        await db.commit()
        if engine is not None:
            await taken_for_empty(engine)
    leader = await sign_in(client, db, "leader@example.com")
    await sign_in(client, db, "reviewer@example.com")
    run = await add_large_review(
        db,
        await user_id_of(db, "reviewer@example.com"),
        items=ITEMS,
        reviewers=10,
        trial=trial,
        settled=settled,
    )
    await add_membership(
        db,
        task_id=run.task_id,
        user_id=await user_id_of(db, "leader@example.com"),
        task_role="project_leader",
    )
    cycle = (await db.get_one(TaskRun, run.run_id)).task_run_cycle_id
    await db.commit()
    annotator = Annotator(await _browser_of(client, db, run.annotator), run.annotator)
    ready = ReadyTask(run.task_id, leader, (run.annotator,), (run.reviewer,))
    work = WorkRun(run.task_id, cycle, run.run_id)
    floor = Floor(db, ready, run.run_type, work, (annotator,), (run.unit_id,), ())
    floor.holders[run.unit_id] = annotator
    return floor, run


type Doing = Callable[[], Awaitable[None]]
type Act = Callable[[httpx.AsyncClient, Floor, LargeReview], Awaitable[Doing]]
"""Prepares something and returns it, so that only the thing itself is watched."""


async def _review(client: httpx.AsyncClient, floor: Floor, run: LargeReview) -> Doing:
    jia = await sender(client, floor, run.reviewer)
    body = await jia.body(run.unit_id)

    async def act() -> None:
        assert ok_data(await jia.send_body(run.unit_id, body))["state"] == "finalized"

    return act


async def _task_overview(_client: httpx.AsyncClient, floor: Floor, run: LargeReview) -> Doing:
    async def act() -> None:
        ok_data(await floor.ready.leader.request("GET", overview_path(run.task_id)))

    return act


async def _member_overview(_client: httpx.AsyncClient, floor: Floor, run: LargeReview) -> Doing:
    async def act() -> None:
        await overview(floor.ready.leader, run.task_id)

    return act


async def _submit_again(_client: httpx.AsyncClient, floor: Floor, run: LargeReview) -> Doing:
    request = await floor.sending(run.unit_id, label("negative"))

    async def act() -> None:
        ok_data(await request)

    return act


async def _submit_first(client: httpx.AsyncClient, floor: Floor, run: LargeReview) -> Doing:
    member = await floor.db.scalar(
        select(TaskMembership.id).where(
            TaskMembership.task_id == run.task_id,
            TaskMembership.task_role == "annotator",
            TaskMembership.id != run.annotator,
        )
    )
    assert member is not None
    slot = await add_slot_on(floor.db, run.unit_id, member)
    floor.holders[slot] = Annotator(await _browser_of(client, floor.db, member), member)
    request = await floor.sending(slot)

    async def act() -> None:
        ok_data(await request)

    return act


def _disable(who: str) -> Act:
    async def prepared(_client: httpx.AsyncClient, floor: Floor, run: LargeReview) -> Doing:
        async def act() -> None:
            member = getattr(run, who)
            assert (await floor.set_status(member, "disabled")).is_success

        return act

    return prepared


ACTS: Mapping[str, Act] = {
    "a review": _review,
    "the task overview": _task_overview,
    "the member overview": _member_overview,
    "a changed answer": _submit_again,
    "a first answer": _submit_first,
    "an annotator is disabled": _disable("annotator"),
    "a reviewer is disabled": _disable("reviewer"),
}


COUNTING = tuple(name for name in ACTS if "disabled" not in name)
"""What counts the slots of the run; disabling somebody takes his work back and counts none."""


async def _check(engine: AsyncEngine, asked: list[Asked], most: int = MOST) -> None:
    """Fail with the statements that go through the run again and again."""
    assert asked
    if engine.dialect.name == "sqlite":
        async with engine.connect() as conn:
            walked = [
                (each[0], await conn.run_sync(run_walked_per_row, each) or scanned)
                for each in asked
                for scanned in [await conn.run_sync(scanned_per_row, each)]
            ]
        assert [each for each in walked if each[1]] == []
        return
    for generic in (False, True):
        visits = await visits_of(engine, asked, generic=generic)
        many = [
            (seen, each[0][:200]) for seen, each in zip(visits, asked, strict=True) if seen > most
        ]
        assert many == [], f"generic: {generic}"


@pytest.mark.parametrize("what", ACTS)
async def test_a_dry_run_is_not_gone_through_for_each_slot(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, what: str
) -> None:
    """Scenario: 二十萬筆都在上限內, what makes it possible for a dry run."""
    engine: AsyncEngine = app.state.engine
    floor, run = await _large_floor(client, account_db)
    act = await ACTS[what](client, floor, run)

    with asked_of(engine.sync_engine) as asked:
        await act()

    await _check(engine, asked)


@pytest.mark.parametrize("what", COUNTING)
async def test_tables_that_are_taken_for_empty_make_no_difference(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, what: str
) -> None:
    """Scenario: 資料庫以為表是空的時照樣數得快: everything was deleted, PostgreSQL counted, and
    then a run was written. Of what writes only the statements under the lock are looked at: finding
    the next item or the next review comes after it, and is not kept from being slow until
    PostgreSQL counts again (clarification Q3)."""
    engine: AsyncEngine = app.state.engine
    floor, run = await _large_floor(client, account_db, engine=engine)
    act = await ACTS[what](client, floor, run)

    if "overview" not in what:
        with asked_around_commit(engine.sync_engine) as (asked, _):
            await act()
    else:
        with asked_of(engine.sync_engine) as asked:
            await act()

    await _check(engine, asked, ONCE)


@pytest.mark.parametrize("trial", [True, False], ids=["ends the round", "then completed"])
async def test_the_last_review_and_completing_the_task(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, trial: bool
) -> None:
    """The last review of a round ends it; that of the official run lets the task be completed."""
    engine: AsyncEngine = app.state.engine
    floor, run = await _large_floor(client, account_db, trial=trial, settled=ITEMS - 1)
    act = await _review(client, floor, run)
    if not trial:
        done = update(TaskTrialRound).values(iaa_computation_status="done")
        await account_db.execute(done.where(TaskTrialRound.task_id == run.task_id))
        await account_db.commit()

    with asked_of(engine.sync_engine) as asked:
        await act()
        if not trial:
            sent = await send_closure(floor.ready.leader, run.task_id, closure("completed"))
            assert sent.is_success, sent.text

    await _check(engine, asked)
