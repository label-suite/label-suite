"""How many items wait for an arbiter and for the project leader (annotation-arbitration
system-design §數字; spec review-arbitration "爭議與例外的數字只有一個來源").

What is left once the leader has resolved some of it is in ``test_exception_numbers.py``. Member
management, the overview and completing the task read the same two counts, and a unit that
only waits for the leader is still one in dispute. The reviews and rulings are sent for real.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.run_progress import ReviewCounts
from app.modules.task.service.run_progress_reader import REVIEW_PROGRESS
from tests.support.annotation_list import exclude_slot, ok_data
from tests.support.arbitration import ruled
from tests.support.closing import assert_review_counts_hold, run_state
from tests.support.lifecycle import closure, send_closure
from tests.support.publications import overview_path
from tests.support.review_floor import Floor
from tests.support.review_sending import ONE, TEXT, THREE, TWO, running_of
from tests.support.ruling import Court, court
from tests.support.task_authz import assert_status
from tests.support.task_members import overview
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

A, B, NEITHER = "annotator", "reviewer", "neither"
DISPUTE = {"decision": "bypass", "reason": "made up"}


async def _pools(floor: Floor) -> tuple[int, int]:
    """Return what member management shows: the items for an arbiter and for the leader."""
    shown = (await overview(floor.ready.leader, floor.ready.id))["reviewAssignments"]
    return shown["disputesPending"], shown["exceptionsPending"]


async def _open(where: Court, db: AsyncSession) -> ReviewCounts:
    """Return what the reviews leave open, as the end of a round and the overview have it."""
    floor = where.floor
    left = await assert_review_counts_hold(REVIEW_PROGRESS, db, floor.ready.id, floor.work.run_id)
    await db.commit()
    data = ok_data(await floor.ready.leader.request("GET", overview_path(floor.ready.id)))
    shown = {each["key"]: each["actual"] for each in data["progress"]["conditions"]}
    assert [
        shown[key] for key in ("reviewsFinalized", "disputesResolved", "exceptionsResolved")
    ] == [left.pending_review, left.disputed, left.exceptions]
    return left


async def test_the_two_pools_count_items(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """爭議池與例外池兩列唯讀, before anything is resolved: none, five, and one that is left."""
    where = await court(client, account_db, outputs=THREE, slots=2)
    first, second = where.floor.slots
    empty = await _pools(where.floor)
    await where.jia.sent(first, dict.fromkeys(THREE, DISPUTE))
    await where.jia.sent(second, dict.fromkeys((ONE, TWO), DISPUTE))
    five = await _pools(where.floor)

    choices = ((ONE, A), (TWO, B), (TEXT, NEITHER))
    await where.settle(first, *(ruled(kind, choice=choice) for kind, choice in choices))

    assert (empty, five, await _pools(where.floor)) == ((0, 0), (5, 0), (2, 1))


async def test_a_changed_review_counts_with_its_last_number(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    where = await court(client, account_db, outputs=THREE)
    [unit] = where.floor.slots
    await where.jia.sent(unit, dict.fromkeys(THREE, DISPUTE))
    await where.jia.sent(unit, {ONE: DISPUTE})

    assert await _pools(where.floor) == (1, 0)
    await where.jia.sent(unit)
    assert await _pools(where.floor) == (0, 0)


async def test_what_waits_for_whom_is_told_apart(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """待審核與待仲裁分開列: one unit in dispute, before and after the ruling."""
    where = await court(audit_client, audit_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: DISPUTE})
    before = await _open(where, audit_db)

    await where.settle(unit, ruled(choice=NEITHER))

    assert before == ReviewCounts(pending_review=0, disputed=1, exceptions=0)
    assert await _open(where, audit_db) == ReviewCounts(0, disputed=1, exceptions=1)
    running = await running_of(audit_db, where.floor)
    assert (await run_state(audit_db, running)).status == "dry_run_in_progress"


async def test_what_was_left_to_the_leader_stays_in_dispute(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S254] 兩者皆非落入例外池."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: DISPUTE})
    before = await _pools(where.floor)

    await where.settle(unit, ruled(choice=NEITHER))

    assert (await where.arbiter.unit(unit))["state"] == "disputed"
    assert (before, await _pools(where.floor)) == ((1, 0), (0, 1))


async def _completed(where: Court) -> httpx.Response:
    ready = where.floor.ready
    return await send_closure(ready.leader, ready.id, closure("completed"))


async def test_completing_the_task_names_what_is_open(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """結案被擋要逐項列原因: two units in dispute, one of them with an item for the
    leader; and a task whose disputes were all settled by rulings is completed."""
    where = await court(audit_client, audit_db, kind="official_run", slots=2)
    first, second = where.floor.slots
    for unit in where.floor.slots:
        await where.jia.sent(unit, {ONE: DISPUTE})
    await where.settle(first, ruled(choice=NEITHER))

    body = assert_status(await _completed(where), 400, "TASK_CLOSURE_INVALID")

    assert [each["code"] for each in body["errors"]] == ["disputes_open", "exceptions_open"]
    assert await _open(where, audit_db) == ReviewCounts(0, disputed=2, exceptions=1)
    await where.settle(second)
    body = assert_status(await _completed(where), 400, "TASK_CLOSURE_INVALID")
    assert [each["code"] for each in body["errors"]] == ["disputes_open", "exceptions_open"]


async def test_a_task_whose_disputes_were_settled_is_completed(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 結案被擋要逐項列原因, the last sentence."""
    where = await court(audit_client, audit_db, kind="official_run", slots=2)
    for unit, choice in zip(where.floor.slots, (A, B), strict=True):
        await where.jia.sent(unit, {ONE: DISPUTE})
        await where.settle(unit, ruled(choice=choice))

    done = await _completed(where)

    assert done.status_code == 201, done.text


async def test_what_was_excluded_and_what_is_of_an_earlier_round_do_not_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The pools go by the cycle the task points at, all of its rounds, and the end by one run."""
    db = account_db
    where = await court(client, db, outputs=(ONE, TWO), slots=4)
    floor, units = where.floor, where.floor.slots
    for unit in units:
        await where.jia.sent(unit, {ONE: DISPUTE})
    for unit in units[:2]:
        await where.settle(unit, ruled(choice=NEITHER))
    whole = await _pools(floor)
    for unit in (units[0], units[2]):
        await exclude_slot(db, unit)

    assert (whole, await _pools(floor)) == ((2, 2), (1, 1))
    assert (await _open(where, db)) == ReviewCounts(0, disputed=2, exceptions=1)
    await close_current_cycle(db, floor.ready.id)
    later = await add_trial_round(db, floor.ready.id)
    assert await _pools(floor) == (0, 0)
    assert await _counts(db, floor.ready.id, later.run_id) == ReviewCounts(0, 0, 0)


async def _counts(db: AsyncSession, task_id: uuid.UUID, run_id: uuid.UUID) -> Any:
    found = await REVIEW_PROGRESS.counts(db, task_id, run_id, 0)
    await db.commit()
    return found
