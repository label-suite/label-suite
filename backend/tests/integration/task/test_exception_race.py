"""Resolving an item while something else happens to it (final-exceptions system-design §同時發生;
spec exception-pool "看到的不是現在的樣子就不寫入").

Every pair is two real connections and goes through the real routes, in both orders. The first one
is stopped with its locks taken, and the second one is seen to wait before the first goes on.
Nothing sleeps, and whatever takes too long is a deadlock. With ``in_turn`` both have passed what is
looked at before any lock, so only what is asked again under the locks tells them apart.

The one order of the locks is the task, his own membership, the slot, the unit; whatever is written
after that only points at the unit.
"""

import asyncio
import uuid
from collections.abc import Coroutine, Iterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskAnnotationAssignment, TaskMembership
from app.modules.task.repository import AnnotationWriteRepository
from tests.support.annotation_list import ok_data
from tests.support.arbitration import arbitration_body, ruled
from tests.support.closing import run_state
from tests.support.exceptions import (
    RESOLUTION,
    Leader,
    another_leader,
    leader_of,
    leave_open,
    resolution_body,
)
from tests.support.leak_scan import sent_statements
from tests.support.mail import PublishSpy
from tests.support.overlap import overlapping
from tests.support.review_sending import ONE, TWO, Kept, kept, running_of
from tests.support.review_workspace import ARBITRATION
from tests.support.ruling import Court, court
from tests.support.task_authz import assert_status
from tests.support.task_lock import WAIT_SECONDS, held_unit, in_turn

pytestmark = pytest.mark.integration

A, B, OUT = "annotator", "reviewer", "exclude"
RESOLVES = "INSERT INTO annotation_exception_resolution"
"""A resolution stands here with all its locks taken."""
RULES = "INSERT INTO annotation_arbitration_vote"
BEGINS = "UPDATE task SET"
"""Everybody begins with the task's lock."""
BYPASS = {"decision": "bypass", "reason": "two"}
RESOLVED = "EXCEPTION_ALREADY_RESOLVED"

each_order = pytest.mark.parametrize("resolved_first", [True, False], ids=["first", "last"])


@pytest.fixture
def engine(app: FastAPI, client: httpx.AsyncClient) -> AsyncEngine:
    """Return the engine the app serves its requests with, once ``client`` has started it."""
    found: AsyncEngine = app.state.engine
    return found


def _written(now: Kept) -> tuple[int, int, int]:
    """Return how many resolutions, final answers and events of resolutions there are."""
    events = [e for e in now.events if e.action in ("exception_resolved", "excluded")]
    return len(now.resolutions), len(now.finals), len(events)


async def _left(
    client: httpx.AsyncClient, db: AsyncSession, *, slots: int = 1, **how: Any
) -> tuple[Court, Leader, Leader]:
    """Return a run whose first unit has two exceptions, and two project leaders."""
    where = await court(client, db, outputs=(ONE, TWO), slots=slots, **how)
    unit = where.floor.slots[0]
    await where.jia.sent(unit, dict.fromkeys((ONE, TWO), BYPASS))
    await leave_open(where, unit, 0, 1)
    return where, leader_of(where.floor), await another_leader(where)


def _resolve(
    who: Leader, item: str, action: str = A, *, revision: int = 0, reason: str = ""
) -> Coroutine[Any, Any, httpx.Response]:
    """Return a resolution, not sent yet."""
    body = resolution_body(action, revision, reason=reason)
    return who.ask(RESOLUTION, item=item, content=body)


# --- 兩位專案負責人真的同時確認 ----------------------------------------------------------


@each_order
async def test_two_leaders_resolve_the_same_item(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, resolved_first: bool
) -> None:
    """Scenario: 兩位專案負責人真的同時確認, the same item: whoever is first, and nobody twice."""
    _, one, other = await _left(client, account_db)
    [item, _] = await one.ids()
    pair = [_resolve(one, item, A, reason="one"), _resolve(other, item, B, reason="other")]

    first, second = await overlapping(
        engine, *(pair if resolved_first else pair[::-1]), stop_before=RESOLVES, then_at=BEGINS
    )

    assert ok_data(first)["pendingCount"] == 1
    assert_status(second, 409, RESOLVED)
    now = await kept(account_db)
    assert _written(now) == (1, 0, 1)
    assert now.resolutions[0].reason == ("one" if resolved_first else "other")


@each_order
async def test_two_items_of_one_unit_are_both_resolved(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, resolved_first: bool
) -> None:
    """The same scenario, two items of one unit: neither is refused, the numbers of the
    confirmations follow one another, and the unit is settled once."""
    where, one, other = await _left(client, account_db, slots=2)
    first, second = await one.ids()
    pair = [_resolve(one, first, B), _resolve(other, second, OUT)]

    async with asyncio.timeout(3 * WAIT_SECONDS):
        tasks = await in_turn(engine, *(pair if resolved_first else pair[::-1]))
        told = [ok_data(await each) for each in tasks]

    assert sorted(each["pendingCount"] for each in told) == [0, 1]
    now = await kept(account_db)
    assert _written(now) == (2, 1, 2)
    assert [each.batch_no for each in now.resolutions] == [1, 2]
    [final] = now.finals
    assert final.assignment_id == where.floor.slots[0]
    assert [bool(each["bypassed"]) for each in final.payload["outputs"]] == [True, False]


@pytest.fixture
def _queue(monkeypatch: pytest.MonkeyPatch) -> Iterator[PublishSpy]:
    """Record what is sent to the queue: the round really ends here."""
    yield PublishSpy().install(monkeypatch)


@pytest.mark.usefixtures("_queue")
@each_order
async def test_the_last_item_and_two_leaders(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    resolved_first: bool,
) -> None:
    """The same scenario, the only item left: the first one ends the round, and the second is still
    told what happened to his item."""
    where, one, other = await _left(audit_client, audit_db)
    first, last = await one.ids()
    await one.resolve(first, A)
    pair = [_resolve(one, last, OUT, revision=1), _resolve(other, last, B, revision=1)]

    async with asyncio.timeout(3 * WAIT_SECONDS):
        tasks = await in_turn(migrated_engine, *(pair if resolved_first else pair[::-1]))
        done, late = [await each for each in tasks]

    assert ok_data(done) == {"pendingCount": 0, "nextId": None, "hasBlocked": False}
    assert_status(late, 409, RESOLVED)
    state = await run_state(audit_db, await running_of(audit_db, where.floor))
    assert (state.status, len(state.jobs)) == ("waiting_iaa_confirmation", 1)
    assert state.records == ("trial_round_completed",)
    assert _written(await kept(audit_db)) == (2, 1, 2)


@each_order
async def test_the_leader_is_disabled(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, resolved_first: bool
) -> None:
    """The same scenario: what he resolved stands, and what comes later is not written."""
    where, _, leaving = await _left(client, account_db)
    [item, _] = await leaving.ids()
    member = await account_db.scalar(
        select(TaskMembership.id).where(
            TaskMembership.user_id == where.arbiter.user_id,
            TaskMembership.task_role == "project_leader",
        )
    )
    await account_db.commit()
    assert member is not None
    resolution = _resolve(leaving, item)
    leave = where.floor.set_status(member, "disabled")

    async with asyncio.timeout(3 * WAIT_SECONDS):
        pair = (resolution, leave) if resolved_first else (leave, resolution)
        done, late = [await each for each in await in_turn(engine, *pair)]
    sent, left = (done, late) if resolved_first else (late, done)

    if resolved_first:
        assert ok_data(sent)["pendingCount"] == 1
    else:
        assert_status(sent, 404, "NOT_FOUND")
    assert left.is_success, left.text
    assert _written(await kept(account_db)) == ((1, 0, 1) if resolved_first else (0, 0, 0))


@each_order
async def test_another_unit_is_ruled_on(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, resolved_first: bool
) -> None:
    """The same scenario: they wait for one another at the task, and both are taken. The arbiter of
    the other unit is the second leader, so the same person's memberships are not in the way."""
    where, one, _ = await _left(client, account_db, slots=2)
    unit = where.floor.slots[1]
    await where.jia.sent(unit, {ONE: BYPASS})
    [item, _] = await one.ids()
    resolution = _resolve(one, item)
    ruling = where.arbiter.ask(ARBITRATION, unit=unit, content=arbitration_body([ruled()]))

    if resolved_first:
        sent, told = await overlapping(
            engine, resolution, ruling, stop_before=RESOLVES, then_at=BEGINS
        )
    else:
        told, sent = await overlapping(
            engine, ruling, resolution, stop_before=RULES, then_at=BEGINS
        )

    assert ok_data(sent)["pendingCount"] == 1
    assert ok_data(told)["state"] == "finalized"
    assert _written(await kept(account_db)) == (1, 1, 1)


# --- the locks -----------------------------------------------------------------------------


async def test_the_locks_are_taken_in_one_order(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """The task, his membership, the slot, the unit; then nothing is locked that somebody else
    could hold while he waits for one of these."""
    _, leader, _ = await _left(client, account_db)
    [item, _] = await leader.ids()

    with sent_statements(engine.sync_engine) as sent:
        ok_data(await _resolve(leader, item))

    written = [" ".join(each.split()) for each in sent]
    marks = {
        "task": "UPDATE task SET",
        "member": "UPDATE task_membership SET",
        "slot": "SELECT task_annotation_assignment.id FROM task_annotation_assignment WHERE",
        "unit": "UPDATE annotation_review_unit SET",
        "resolution": RESOLVES,
        "history": "INSERT INTO annotation_history_event",
    }
    begun = next(n for n, each in enumerate(written) if each.startswith(marks["task"]))
    found = [
        name for each in written[begun:] for name, mark in marks.items() if each.startswith(mark)
    ]
    assert found[:5] == ["task", "member", "slot", "unit", "resolution"]
    # The history locks the slot too, which is his by then.
    assert found[-1] == "history" and set(found[5:]) <= {"slot", "history"}


async def test_what_he_owes_by_then_is_asked_under_the_lock(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Handing out an annotation does not lock the task, so it can come after everything else was
    looked at. It is written here in his own transaction, which sees it like a committed one."""
    where, leader, _ = await _left(client, account_db)
    unit = where.floor.slots[0]
    [item, _] = await leader.ids()
    himself = await where.floor.join(await leader.user_id(), "annotator")
    slot = await account_db.get_one(TaskAnnotationAssignment, unit)
    values = {
        "task_id": slot.task_id,
        "task_run_id": slot.task_run_id,
        "dataset_item_id": slot.dataset_item_id,
        "slot_no": 9,
        "assignee_membership_id": himself,
        "created_at": slot.created_at,
        "updated_at": slot.updated_at,
    }
    await account_db.commit()
    touch = AnnotationWriteRepository.touch_membership

    async def handed_out(self: AnnotationWriteRepository, *given: Any) -> Any:
        self._session.add(TaskAnnotationAssignment(id=uuid.uuid4(), **values))
        await self._session.flush()
        return await touch(self, *given)

    monkeypatch.setattr(AnnotationWriteRepository, "touch_membership", handed_out)
    refused = await _resolve(leader, item)

    assert_status(refused, 409, "REVIEW_OWN_ITEM_PENDING")
    assert _written(await kept(account_db)) == (0, 0, 0)


async def test_whoever_is_refused_waits_for_nobody(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 拒絕不必等別人的處置, on both databases; a repeat does not wait either."""
    where, leader, other = await _left(client, account_db, slots=2)
    unit = where.floor.slots[0]
    done, item = await leader.ids()
    await leader.resolve(done, A)
    await where.arbiter.owes(unit)
    outsider = Leader(where.floor, where.jia.who.browser)

    async with held_unit(engine, where.floor.ready.id, unit), asyncio.timeout(WAIT_SECONDS):
        assert_status(await _resolve(outsider, item), 404, "NOT_FOUND")
        for each in (done, item):
            assert_status(await _resolve(other, each), 409, "REVIEW_OWN_ITEM_PENDING")
        assert_status(await _resolve(leader, done, B), 409, RESOLVED)
        custom = resolution_body("custom", 1, customAnswer={"value": None, "bypassed": True})
        invalid = await leader.ask(RESOLUTION, item=item, content=custom)
        assert_status(invalid, 400, "EXCEPTION_INVALID")
        ok_data(await _resolve(leader, done))
