"""Sending a review while the members of the task or the assignment of other units change (spec
review-submission "和別的動作同時發生時不卡住也不寫錯"; annotation-review-submission system-design
§同時發生).

Two real connections and the real routes, in both orders. On PostgreSQL the first one is stopped
inside its transaction with its locks taken; whatever takes too long is a deadlock. SQLite has one
writer at a time, so there the pairs run one after the other, with the same outcome.
"""

import asyncio
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Literal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.service.review_backlog import BacklogLimits
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.support.annotation_list import ok_data
from tests.support.annotation_writes import label
from tests.support.history import add_slot_on
from tests.support.iaa import worker_app
from tests.support.overlap import in_order
from tests.support.review_backlog import clear_run
from tests.support.review_floor import Floor
from tests.support.review_sending import ONE, Kept, desk, kept
from tests.support.review_units import give_unit
from tests.support.task_authz import assert_status
from tests.support.task_lock import WAIT_SECONDS
from tests.support.thread_pause import held_at

pytestmark = pytest.mark.integration

REVIEWED = "INSERT INTO annotation_review_submission_revision"
"""A review stands here with all its locks taken."""
NEW_UNIT = "INSERT INTO annotation_review_unit"
"""A first submission stands here with the run locked."""
WAITING = "SELECT annotation_review_unit.assignment_id, annotation_review_unit.dataset_item_id"
"""A change of a reviewer stands here with the run locked and the units taken off who left."""
MEMBER_WRITTEN = "INSERT INTO audit_events"
"""A change of an annotator stands here with the member and his slots locked."""
ASSIGN = "UPDATE annotation_review_unit SET reviewer_membership_id"
"""The job stands here with the run locked."""

DISPUTE = {ONE: {**label("negative"), "decision": "modify", "reason": "one"}}

type Leaving = Literal["disabled", "removed"]
each_order = pytest.mark.parametrize("sent_first", [True, False], ids=["sent first", "sent last"])
each_way = pytest.mark.parametrize("how", ["disabled", "removed"])


@pytest.fixture
def engine(app: FastAPI, client: httpx.AsyncClient) -> AsyncEngine:
    """Return the engine the app serves its requests with, once ``client`` has started it."""
    found: AsyncEngine = app.state.engine
    return found


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


def _versions(now: Kept) -> dict[uuid.UUID, tuple[int, uuid.UUID | None]]:
    """Return how often each unit was reviewed and whose it is."""
    return {
        each.assignment_id: (each.review_version, each.reviewer_membership_id) for each in now.units
    }


async def _leave(floor: Floor, member: uuid.UUID, how: Leaving) -> httpx.Response:
    if how == "removed":
        return await floor.remove(member)
    return await floor.set_status(member, how)


@each_order
@each_way
async def test_the_reviewer_leaves(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    how: Leaving,
    sent_first: bool,
) -> None:
    """A review that was sent stays his with its unit; one that comes later is not written."""
    floor, jia = await desk(client, account_db, slots=2)
    slot, pending = floor.slots
    _, yi = floor.reviewers
    body = await jia.body(slot, DISPUTE)
    send, leave = jia.send_body(slot, body), _leave(floor, jia.who.member, how)

    if sent_first:
        sent, left = await in_order(engine, send, leave, stop_before=REVIEWED)
        ok_data(sent)
    else:
        left, sent = await in_order(engine, leave, send, stop_before=WAITING)
        assert_status(sent, 404, "NOT_FOUND")

    assert left.is_success, left.text
    now = await kept(account_db)
    mine = (1, jia.who.member) if sent_first else (0, yi)
    assert _versions(now) == {slot: mine, pending: (0, yi)}
    assert len(now.revisions) == (1 if sent_first else 0)


@each_order
@each_way
async def test_the_annotator_leaves(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    how: Leaving,
    sent_first: bool,
) -> None:
    """What he submitted is reviewed all the same, and stays his."""
    floor, jia = await desk(client, account_db)
    [slot] = floor.slots
    author = floor.annotators[0].member
    before = (await kept(account_db)).records
    body = await jia.body(slot, DISPUTE)
    send, leave = jia.send_body(slot, body), _leave(floor, author, how)

    if sent_first:
        sent, left = await in_order(engine, send, leave, stop_before=REVIEWED)
    else:
        left, sent = await in_order(engine, leave, send, stop_before=MEMBER_WRITTEN)

    assert left.is_success, left.text
    assert ok_data(sent)["state"] == "disputed"
    now = await kept(account_db)
    assert _versions(now) == {slot: (1, jia.who.member)}
    assert now.records == before


@each_order
async def test_another_reviewer_joins(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, sent_first: bool
) -> None:
    """He takes what nobody has, and not what was just reviewed."""
    db = account_db
    floor, jia = await desk(client, db, slots=2)
    slot, waiting = floor.slots
    await give_unit(db, waiting, None)
    for other in floor.reviewers[1:]:
        assert (await floor.set_status(other, "disabled")).is_success
    await give_unit(db, slot, jia.who.member)
    await give_unit(db, waiting, None)
    joining = await add_user(db, email="joining@example.com", plain=None)
    body = await jia.body(slot, DISPUTE)
    send, join = jia.send_body(slot, body), floor.join(joining.id)

    if sent_first:
        sent, joined = await in_order(engine, send, join, stop_before=REVIEWED)
    else:
        joined, sent = await in_order(engine, join, send, stop_before=WAITING)

    assert ok_data(sent)["state"] == "disputed"
    units = _versions(await kept(db))
    assert units[slot] == (1, jia.who.member)
    assert units[waiting][0] == 0
    assert units[waiting][1] in (joined, jia.who.member)


@each_order
async def test_somebody_else_submits_for_the_first_time(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, sent_first: bool
) -> None:
    """His unit is assigned while the review holds its own; neither waits for the other."""
    floor, jia = await desk(client, account_db, slots=1, annotators=2)
    [slot] = floor.slots
    late = await _another_slot(floor)
    send = jia.send_body(slot, await jia.body(slot, DISPUTE))
    submit = await floor.sending(late, label())

    if sent_first:
        sent, submitted = await in_order(engine, send, submit, stop_before=REVIEWED, waits=False)
    else:
        submitted, sent = await in_order(engine, submit, send, stop_before=NEW_UNIT, waits=False)

    ok_data(submitted)
    assert ok_data(sent)["state"] == "disputed"
    units = _versions(await kept(account_db))
    assert units[slot] == (1, jia.who.member)
    assert units[late][0] == 0 and units[late][1] in floor.reviewers


async def _another_slot(floor: Floor) -> uuid.UUID:
    """Give the second annotator the item of the first slot as well."""
    who = floor.annotators[1]
    added = await add_slot_on(floor.db, floor.slots[0], who.member)
    floor.holders[added] = who
    return added


@each_order
async def test_the_job_gives_out_what_nobody_has(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    worker: LabelSuiteCelery,
    sent_first: bool,
) -> None:
    """The unit under review keeps its reviewer, and what waited is given out all the same."""
    db = account_db
    floor, jia = await desk(client, db, slots=3)
    slot, *waiting = floor.slots
    for each in waiting:
        await give_unit(db, each, None)
    body = await jia.body(slot, DISPUTE)

    async def job() -> int:
        return await asyncio.to_thread(clear_run, worker, floor, BacklogLimits())

    if sent_first:
        sent, given = await in_order(
            engine, jia.send_body(slot, body), job(), stop_before=REVIEWED, waits=False
        )
    elif engine.dialect.name == "sqlite":
        given, sent = await job(), await jia.send_body(slot, body)
    else:
        async with asyncio.timeout(3 * WAIT_SECONDS), held_at(ASSIGN) as hold:
            working = asyncio.create_task(job())
            await hold.reached.wait()
            sent = await jia.send_body(slot, body)
            hold.go_on.set()
            given = await working

    assert ok_data(sent)["state"] == "disputed"
    assert given == len(waiting)
    units = _versions(await kept(db))
    assert units[slot] == (1, jia.who.member)
    assert all(units[each][0] == 0 and units[each][1] in floor.reviewers for each in waiting)
