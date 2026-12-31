"""Ruling on a unit while something else happens to it (annotation-arbitration system-design
§同時發生; spec review-arbitration "重送得到同一個結果，晚到的不寫入").

Every pair is two real connections and goes through the real routes, in both orders. The first one
is stopped with its locks taken, and the second one is seen to wait before the first goes on.
Nothing sleeps, and whatever takes too long is a deadlock. With ``in_turn`` both have passed what is
looked at before any lock, so only what is asked again under the locks tells them apart.
"""

import asyncio
from collections.abc import Coroutine, Iterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.annotation_list import ok_data
from tests.support.annotation_writes import label
from tests.support.arbitration import arbitration_body, ruled
from tests.support.closing import run_state
from tests.support.leak_scan import sent_statements
from tests.support.mail import PublishSpy
from tests.support.overlap import overlapping
from tests.support.review_sending import ONE, Kept, kept, running_of
from tests.support.review_workspace import ARBITRATION
from tests.support.ruling import Court, court
from tests.support.task_authz import assert_status
from tests.support.task_lock import WAIT_SECONDS, held_unit, in_turn

pytestmark = pytest.mark.integration

RULED = "INSERT INTO annotation_arbitration_vote"
"""A ruling stands here with all its locks taken."""
REVIEWED = "INSERT INTO annotation_review_submission_revision"
"""A review stands here with all its locks taken."""
BEGINS = "UPDATE task SET"
"""Both begin with the task's lock."""

DISPUTE = {ONE: {**label("negative"), "decision": "modify", "reason": "one"}}
OTHER = {ONE: {"decision": "bypass", "reason": "two"}}

each_order = pytest.mark.parametrize("ruled_first", [True, False], ids=["ruled first", "last"])


@pytest.fixture
def engine(app: FastAPI, client: httpx.AsyncClient) -> AsyncEngine:
    """Return the engine the app serves its requests with, once ``client`` has started it."""
    found: AsyncEngine = app.state.engine
    return found


def _written(now: Kept) -> tuple[int, int, int, int]:
    """Return how many reviews, votes, final answers and events of rulings there are."""
    events = [each for each in now.events if each.action == "adjudicated"]
    return len(now.revisions), len(now.votes), len(now.finals), len(events)


def _rule(
    where: Court, slot: int = 0, *, by: str = "arbiter", choice: str = "reviewer"
) -> Coroutine[Any, Any, httpx.Response]:
    """Return a whole ruling on a unit, not sent yet."""
    body = arbitration_body([ruled(choice=choice, reason=by)])
    who = where.arbiter if by == "arbiter" else where.other
    return who.ask(ARBITRATION, unit=where.floor.slots[slot], content=body)


# --- 裁定和別的動作真的同時發生 ---------------------------------------------------------


@each_order
async def test_two_arbiters_rule_on_the_same_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, ruled_first: bool
) -> None:
    """Scenario: 裁定和別的動作真的同時發生, two arbiters: whoever is first, and nobody twice."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    names = ("arbiter", "other") if ruled_first else ("other", "arbiter")

    first, second = await overlapping(
        engine,
        _rule(where, by=names[0]),
        _rule(where, by=names[1], choice="neither"),
        stop_before=RULED,
        then_at=BEGINS,
    )

    assert ok_data(first)["state"] == "finalized"
    assert_status(second, 409, "ARBITRATION_ALREADY_RULED")
    now = await kept(account_db)
    assert _written(now) == (1, 1, 1, 1)
    assert (now.votes[0].reason, now.votes[0].choice) == (names[0], "reviewer")


@each_order
async def test_the_reviewer_changes_his_review(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, ruled_first: bool
) -> None:
    """The same scenario, a ruling and a change: no vote ever points at a review of before."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    change = where.jia.send_body(unit, await where.jia.body(unit, OTHER))

    if ruled_first:
        sent, refused = await overlapping(
            engine, _rule(where), change, stop_before=RULED, then_at=BEGINS
        )
        assert ok_data(sent)["state"] == "finalized"
        assert_status(refused, 409, "REVIEW_UNIT_NOT_REVIEWABLE")
    else:
        sent, refused = await overlapping(
            engine, change, _rule(where), stop_before=REVIEWED, then_at=BEGINS
        )
        assert ok_data(sent)["state"] == "disputed"
        assert_status(refused, 409, "ARBITRATION_REVIEW_CHANGED")

    now = await kept(account_db)
    assert _written(now) == ((1, 1, 1, 1) if ruled_first else (2, 0, 0, 0))
    assert [vote.review_revision_id for vote in now.votes] == [
        each.id for each in now.revisions if ruled_first
    ]


@each_order
async def test_the_arbiter_is_disabled(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, ruled_first: bool
) -> None:
    """The same scenario: what he ruled stands, and what comes later is not written. The one who
    waits was found to be allowed to before the other one wrote."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    ruling = _rule(where)
    leave = where.floor.set_status(where.arbiter.member, "disabled")

    async with asyncio.timeout(3 * WAIT_SECONDS):
        pair = (ruling, leave) if ruled_first else (leave, ruling)
        leading, following = await in_turn(engine, *pair)
        done, late = await leading, await following
    sent, left = (done, late) if ruled_first else (late, done)

    if ruled_first:
        assert ok_data(sent)["state"] == "finalized"
    else:
        assert_status(sent, 404, "NOT_FOUND")
    assert left.is_success, left.text
    now = await kept(account_db)
    assert _written(now) == ((1, 1, 1, 1) if ruled_first else (1, 0, 0, 0))
    assert [unit.ruled_by_membership_id for unit in now.units] == [
        where.arbiter.member if ruled_first else None
    ]


async def test_the_arbiter_is_removed_and_still_annotates(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 等待時被移出名冊而還有別的角色: he waits for the task's lock while the leader
    removes him as a reviewer. That he is an annotator of the task as well is no part of the answer:
    only the role in the path counts, so the unit is not found."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    await where.floor.join(where.arbiter.user_id, "annotator")
    ruling = _rule(where)

    async with asyncio.timeout(3 * WAIT_SECONDS):
        leaving = where.floor.remove(where.arbiter.member)
        left, refused = [await each for each in await in_turn(engine, leaving, ruling)]

    assert left.status_code == 204, left.text
    told = assert_status(refused, 404, "NOT_FOUND")
    assert told["data"] is None
    assert _written(await kept(account_db)) == (1, 0, 0, 0)


@each_order
async def test_another_unit_is_reviewed(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, ruled_first: bool
) -> None:
    """The same scenario: they wait for one another at the task, and both are taken."""
    where = await court(client, account_db, slots=2)
    unit, other = where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    review = where.jia.send_body(other, await where.jia.body(other, DISPUTE))

    if ruled_first:
        sent, reviewed = await overlapping(
            engine, _rule(where), review, stop_before=RULED, then_at=BEGINS
        )
    else:
        reviewed, sent = await overlapping(
            engine, review, _rule(where), stop_before=REVIEWED, then_at=BEGINS
        )

    assert ok_data(sent)["state"] == "finalized"
    assert ok_data(reviewed)["state"] == "disputed"
    assert _written(await kept(account_db)) == (2, 1, 1, 1)


@each_order
async def test_two_units_are_ruled_on(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, ruled_first: bool
) -> None:
    """Different units of one run: neither is refused, in either order."""
    where = await court(client, account_db, slots=3)
    for unit in where.floor.slots[:2]:
        await where.jia.sent(unit, DISPUTE)
    pair = [_rule(where, 0), _rule(where, 1, by="other")]

    one, other = await overlapping(
        engine, *(pair if ruled_first else pair[::-1]), stop_before=RULED, then_at=BEGINS
    )

    assert ok_data(one)["state"] == ok_data(other)["state"] == "finalized"
    assert _written(await kept(account_db)) == (2, 2, 2, 2)


async def test_the_slot_is_locked_before_the_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """The order of everybody who locks both. The history locks the slot as well, so whoever took
    the unit alone would wait for the slot with the unit in his hands."""
    where = await court(client, account_db)
    await where.jia.sent(where.floor.slots[0], DISPUTE)

    with sent_statements(engine.sync_engine) as sent:
        ok_data(await _rule(where))

    written = [" ".join(each.split()) for each in sent]
    held = next(n for n, each in enumerate(written) if each.startswith("UPDATE task_membership"))
    locks = ("SELECT task_annotation_assignment.id FROM", "UPDATE annotation_review_unit SET")
    found = [each for each in written[held:] if each.startswith(locks)]
    assert found[0].startswith(locks[0]) and found[1].startswith(locks[1])


# --- 最後一個單位也說得出原因 -----------------------------------------------------------


@pytest.fixture
def _queue(monkeypatch: pytest.MonkeyPatch) -> Iterator[PublishSpy]:
    """Record what is sent to the queue: the round really ends here."""
    yield PublishSpy().install(monkeypatch)


async def _last_unit(
    client: httpx.AsyncClient,
    db: AsyncSession,
    engine: AsyncEngine,
    pair: Any,
) -> tuple[Court, httpx.Response, httpx.Response]:
    """Let two act on the only unit of a round, each after he was found to be allowed to."""
    where = await court(client, db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    first, second = await pair(where)
    async with asyncio.timeout(3 * WAIT_SECONDS):
        leading, following = await in_turn(engine, first, second)
        done, late = await leading, await following
    ok_data(done)
    state = await run_state(db, await running_of(db, where.floor))
    assert (state.status, len(state.jobs)) == ("waiting_iaa_confirmation", 1)
    assert state.records == ("trial_round_completed",)
    return where, done, late


@pytest.mark.usefixtures("_queue")
async def test_the_last_unit_and_two_arbiters(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 最後一個單位也說得出原因 (1)."""

    async def pair(where: Court) -> Any:
        return _rule(where, choice="annotator"), _rule(where, by="other")

    _, done, late = await _last_unit(audit_client, audit_db, migrated_engine, pair)

    assert ok_data(done)["state"] == "finalized"
    assert_status(late, 409, "ARBITRATION_ALREADY_RULED")
    now = await kept(audit_db)
    assert (_written(now), now.votes[0].choice) == ((1, 1, 1, 1), "annotator")


@pytest.mark.usefixtures("_queue")
async def test_the_last_unit_and_a_review_that_settles_it(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 最後一個單位也說得出原因 (2)."""

    async def pair(where: Court) -> Any:
        [unit] = where.floor.slots
        return where.jia.send_body(unit, await where.jia.body(unit)), _rule(where)

    _, done, late = await _last_unit(audit_client, audit_db, migrated_engine, pair)

    assert ok_data(done)["state"] == "finalized"
    assert_status(late, 409, "ARBITRATION_REVIEW_CHANGED")
    assert _written(await kept(audit_db)) == (2, 0, 0, 0)


@pytest.mark.usefixtures("_queue")
async def test_the_last_unit_and_a_review_that_comes_too_late(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 最後一個單位也說得出原因 (3)."""

    async def pair(where: Court) -> Any:
        [unit] = where.floor.slots
        change = where.jia.send_body(unit, await where.jia.body(unit, OTHER))
        return _rule(where, choice="annotator"), change

    _, _, late = await _last_unit(audit_client, audit_db, migrated_engine, pair)

    assert_status(late, 409, "REVIEW_UNIT_NOT_REVIEWABLE")
    assert _written(await kept(audit_db)) == (1, 1, 1, 1)


@pytest.mark.usefixtures("_queue")
async def test_the_same_ruling_twice_at_the_same_time_is_one(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 裁定重送不多寫, a second click that overlaps with the one that ends the round."""

    async def pair(where: Court) -> Any:
        return _rule(where), _rule(where)

    _, done, late = await _last_unit(audit_client, audit_db, migrated_engine, pair)

    assert ok_data(done) == ok_data(late)
    assert _written(await kept(audit_db)) == (1, 1, 1, 1)


# --- 拒絕不必等別人裁定 -----------------------------------------------------------------


async def test_whoever_is_refused_waits_for_nobody(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 拒絕不必等別人裁定, on both databases; a repeat does not wait either."""
    where = await court(client, account_db, slots=2)
    unit, done = where.floor.slots
    for each in where.floor.slots:
        await where.jia.sent(each, DISPUTE)
    await where.settle(done, ruled(choice="neither"))
    await where.other.owes(unit)
    await where.other.owes(done)
    refusals: list[tuple[Any, dict[str, Any], int, str]] = [
        (where.jia.who, {}, 409, "ARBITRATION_NOT_ALLOWED"),
        (where.other, {}, 409, "REVIEW_OWN_ITEM_PENDING"),
        (where.arbiter, {"choice": None}, 400, "ARBITRATION_INVALID"),
        (where.arbiter, {"item_key": "x"}, 422, "VALIDATION_FAILED"),
    ]

    async with held_unit(engine, where.floor.ready.id, unit), asyncio.timeout(WAIT_SECONDS):
        for who, item, status, code in refusals:
            assert_status(await where.rule(unit, ruled(**item), by=who), status, code)
        changed = await where.rule(unit, revision="7")
        assert_status(changed, 409, "ARBITRATION_REVIEW_CHANGED")
    async with held_unit(engine, where.floor.ready.id, done), asyncio.timeout(WAIT_SECONDS):
        ok_data(await where.rule(done, ruled(choice="neither")))
        assert_status(await where.rule(done), 409, "ARBITRATION_ALREADY_RULED")

    assert _written(await kept(account_db)) == (2, 1, 0, 1)
