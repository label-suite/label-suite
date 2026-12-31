"""A project leader rules on a unit while something else happens to it (leader-rulings system-design
§同時發生; spec leader-rulings "變了就不寫入，重送得到同樣的結果").

Every pair is two real connections and goes through the real routes, in both orders. With
``in_turn`` both have passed what is looked at before any lock, so only what is asked again under
the locks tells them apart. Nothing sleeps, and whatever takes too long is a deadlock.
"""

import asyncio
from collections.abc import Coroutine, Iterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.factories.tasks import add_membership
from tests.support.annotation_list import ok_data
from tests.support.arbitration import annotated_by, arbitration_body, ruled
from tests.support.closing import run_state
from tests.support.leader_rulings import (
    RULE,
    Ruler,
    let_arbitrate,
    ruler_of,
)
from tests.support.leak_scan import sent_statements
from tests.support.mail import PublishSpy
from tests.support.pause import read_during
from tests.support.review_sending import ONE, Kept, kept, running_of
from tests.support.review_workspace import ARBITRATION
from tests.support.ruling import Court, court
from tests.support.task_authz import assert_status
from tests.support.task_lock import WAIT_SECONDS, held_unit, in_turn

pytestmark = pytest.mark.integration

A, B, NEITHER = "annotator", "reviewer", "neither"
BYPASS = {"decision": "bypass", "reason": "one"}

each_order = pytest.mark.parametrize("ruled_first", [True, False], ids=["ruled first", "last"])


@pytest.fixture
def engine(app: FastAPI, client: httpx.AsyncClient) -> AsyncEngine:
    """Return the engine the app serves its requests with, once ``client`` has started it."""
    found: AsyncEngine = app.state.engine
    return found


async def _open(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Court, Ruler]:
    """Return a run whose units are in dispute with nobody who arbitrates, and its leader."""
    where = await court(client, db, **how)
    for unit in where.floor.slots:
        await where.jia.sent(unit, {ONE: BYPASS})
    await let_arbitrate(where.floor)
    return where, ruler_of(where.floor)


async def _another(where: Court) -> Ruler:
    """Make a reviewer of the floor its second project leader."""
    db, task_id = where.floor.db, where.floor.ready.id
    await add_membership(
        db, task_id=task_id, user_id=where.other.user_id, task_role="project_leader"
    )
    await db.commit()
    return Ruler(where.floor, where.other.browser)


def _rule(
    ruler: Ruler, choice: str = B, *, slot: int = 0, reason: str = "his"
) -> Coroutine[Any, Any, httpx.Response]:
    """Return a whole ruling on a unit, not sent yet."""
    body = arbitration_body([ruled(choice=choice, reason=reason)])
    return ruler.ask(RULE, unit=ruler.floor.slots[slot], content=body)


async def _both(
    engine: AsyncEngine,
    ruling: Coroutine[Any, Any, httpx.Response],
    other: Coroutine[Any, Any, httpx.Response],
    *,
    ruled_first: bool,
) -> tuple[httpx.Response, httpx.Response]:
    """Let one take the task's lock while the other waits for it; return both, the ruling first."""
    async with asyncio.timeout(3 * WAIT_SECONDS):
        pair = (ruling, other) if ruled_first else (other, ruling)
        done, late = [await each for each in await in_turn(engine, *pair)]
    return (done, late) if ruled_first else (late, done)


def _written(now: Kept) -> tuple[int, int, int, int]:
    """Return how many reviews, votes, final answers and events of rulings there are."""
    events = [each for each in now.events if each.action == "adjudicated"]
    return len(now.revisions), len(now.votes), len(now.finals), len(events)


# --- 裁定和別的動作真的同時發生 ---------------------------------------------------------


@each_order
async def test_two_leaders_rule_on_the_same_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, *, ruled_first: bool
) -> None:
    """Scenario: 裁定和別的動作真的同時發生, two leaders: whoever is first, and nobody twice."""
    where, one = await _open(client, account_db)
    other = await _another(where)

    mine, his = await _both(
        engine, _rule(one, A, reason="one"), _rule(other, reason="other"), ruled_first=ruled_first
    )

    done, late = (mine, his) if ruled_first else (his, mine)
    assert ok_data(done) == {"state": "finalized", "exceptionCount": 0}
    assert_status(late, 409, "ARBITRATION_ALREADY_RULED")
    now = await kept(account_db)
    assert _written(now) == (1, 1, 1, 1)
    assert now.votes[0].reason == ("one" if ruled_first else "other")


async def _away(where: Court) -> Coroutine[Any, Any, httpx.Response]:
    """Disable the only arbiter; return the request that lets him in again, not sent yet.

    The roster of a published task cannot be changed, so this is how an arbiter comes to it.
    """
    floor, member = where.floor, where.arbiter.member
    await let_arbitrate(floor, member)
    assert (await floor.set_status(member, "disabled")).is_success
    return floor.set_status(member, "active")


@each_order
async def test_an_arbiter_comes_back(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, *, ruled_first: bool
) -> None:
    """The same scenario: whoever comes first. The leader has read that nobody can arbitrate."""
    where, ruler = await _open(client, account_db)
    [unit] = where.floor.slots

    sent, back = await _both(engine, _rule(ruler), await _away(where), ruled_first=ruled_first)

    assert back.is_success, back.text
    if ruled_first:
        assert ok_data(sent)["state"] == "finalized"
        assert_status(await where.rule(unit), 409, "ARBITRATION_ALREADY_RULED")
        assert _written(await kept(account_db)) == (1, 1, 1, 1)
    else:
        assert_status(sent, 409, "LEADER_RULING_NOT_OPEN")
        assert _written(await kept(account_db)) == (1, 0, 0, 0)
        assert (await where.rule(unit)).status_code == 200


async def test_an_arbiter_who_is_a_party_comes_back(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """The unit stays open, and what is kept is why it is open now and not when he read it."""
    where, ruler = await _open(client, account_db)
    [unit] = where.floor.slots
    annotates = await where.floor.join(where.arbiter.user_id, "annotator")
    await annotated_by(account_db, unit, annotates)

    sent, back = await _both(engine, _rule(ruler), await _away(where), ruled_first=False)

    assert back.is_success, back.text
    assert ok_data(sent)["state"] == "finalized"
    assert [each.ruled_as for each in (await kept(account_db)).votes] == [
        "leader_arbiters_involved"
    ]


@each_order
async def test_the_only_arbiter_rules_while_he_is_disabled(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, *, ruled_first: bool
) -> None:
    """The same scenario, three of them: there is one ruling, his or the leader's."""
    where, ruler = await _open(client, account_db)
    [unit] = where.floor.slots
    await let_arbitrate(where.floor, where.arbiter.member)
    body = arbitration_body([ruled(choice=A, reason="arbiter")])
    his = where.arbiter.ask(ARBITRATION, unit=unit, content=body)
    disabled = where.floor.set_status(where.arbiter.member, "disabled")

    if ruled_first:
        sent, left = await _both(engine, his, disabled, ruled_first=True)
        told = await _rule(ruler)
        assert ok_data(sent)["state"] == "finalized"
        assert_status(told, 409, "ARBITRATION_ALREADY_RULED")
        assert left.is_success, left.text
    else:

        async def meanwhile() -> None:
            assert (await disabled).is_success
            ok_data(await _rule(ruler))

        sent = await read_during(engine.sync_engine, "UPDATE task SET", his, meanwhile)
        assert_status(sent, 404, "NOT_FOUND")

    now = await kept(account_db)
    assert _written(now) == (1, 1, 1, 1)
    assert [each.ruled_as for each in now.votes] == [
        "arbiter" if ruled_first else "leader_no_arbiter"
    ]


@each_order
async def test_the_reviewer_changes_his_review(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, *, ruled_first: bool
) -> None:
    """The same scenario, a ruling and a change: exactly one of them is taken."""
    where, ruler = await _open(client, account_db)
    [unit] = where.floor.slots
    another = {ONE: BYPASS | {"reason": "two"}}
    change = where.jia.send_body(unit, await where.jia.body(unit, another))

    sent, changed = await _both(engine, _rule(ruler), change, ruled_first=ruled_first)

    if ruled_first:
        assert ok_data(sent)["state"] == "finalized"
        assert_status(changed, 409, "REVIEW_UNIT_NOT_REVIEWABLE")
    else:
        assert ok_data(changed)["state"] == "disputed"
        assert_status(sent, 409, "ARBITRATION_REVIEW_CHANGED")
    assert _written(await kept(account_db)) == ((1, 1, 1, 1) if ruled_first else (2, 0, 0, 0))


@pytest.fixture
def _queue(monkeypatch: pytest.MonkeyPatch) -> Iterator[PublishSpy]:
    """Record what is sent to the queue: the round really ends here."""
    yield PublishSpy().install(monkeypatch)


@pytest.mark.usefixtures("_queue")
@pytest.mark.parametrize("same", [False, True], ids=["another ruling", "the same person twice"])
async def test_the_last_unit_and_two_who_rule_on_it(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    *,
    same: bool,
) -> None:
    """The same scenario, the last unit: the first one ends the round, and whoever is late is still
    told what happened to the unit. A second click gets the first result."""
    where, one = await _open(audit_client, audit_db)
    other = one if same else await _another(where)

    done, late = await _both(migrated_engine, _rule(one), _rule(other), ruled_first=True)

    assert ok_data(done) == {"state": "finalized", "exceptionCount": 0}
    if same:
        assert ok_data(late) == ok_data(done)
    else:
        assert_status(late, 409, "ARBITRATION_ALREADY_RULED")
    state = await run_state(audit_db, await running_of(audit_db, where.floor))
    assert (state.status, len(state.jobs)) == ("waiting_iaa_confirmation", 1)
    assert state.records == ("trial_round_completed",)
    assert _written(await kept(audit_db)) == (1, 1, 1, 1)


# --- the locks -----------------------------------------------------------------------------


async def test_the_locks_are_taken_in_one_order(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """The task, his membership, the slot, the unit, as an arbiter's ruling and a review."""
    _, ruler = await _open(client, account_db)

    with sent_statements(engine.sync_engine) as sent:
        ok_data(await _rule(ruler))

    written = [" ".join(each.split()) for each in sent]
    locks = (
        "UPDATE task SET",
        "UPDATE task_membership SET",
        "SELECT task_annotation_assignment.id FROM task_annotation_assignment",
        "UPDATE annotation_review_unit SET",
        "INSERT INTO annotation_arbitration_vote",
    )
    begun = next(n for n, each in enumerate(written) if each.startswith(locks[0]))
    first = [
        next(n for n, each in enumerate(written) if n >= begun and each.startswith(lock))
        for lock in locks
    ]
    assert first == sorted(first)


async def test_whoever_is_refused_waits_for_nobody(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """拒絕 MUST NOT 等別人的寫入, on both databases; a repeat does not wait either."""
    where, ruler = await _open(client, account_db, slots=2)
    unit, done = where.floor.slots
    other = await _another(where)
    ok_data(await _rule(ruler, NEITHER, slot=1))
    await where.other.owes(unit)
    outsider = Ruler(where.floor, where.jia.who.browser)
    task_id = where.floor.ready.id

    async def refused(who: Ruler, body: dict[str, Any], status: int, code: str) -> None:
        assert_status(await who.ask(RULE, unit=unit, content=body), status, code)

    async with held_unit(engine, task_id, unit), asyncio.timeout(WAIT_SECONDS):
        await refused(outsider, arbitration_body(), 404, "NOT_FOUND")
        await refused(other, arbitration_body(), 409, "REVIEW_OWN_ITEM_PENDING")
        await refused(ruler, arbitration_body([ruled(choice=None)]), 400, "ARBITRATION_INVALID")
        await refused(ruler, arbitration_body([ruled(item_key="x")]), 422, "VALIDATION_FAILED")
        await refused(ruler, arbitration_body(None, "7"), 409, "ARBITRATION_REVIEW_CHANGED")
    async with held_unit(engine, task_id, done), asyncio.timeout(WAIT_SECONDS):
        ok_data(await _rule(ruler, NEITHER, slot=1))
        assert_status(await _rule(ruler, slot=1), 409, "ARBITRATION_ALREADY_RULED")
    await let_arbitrate(where.floor, where.arbiter.member)
    async with held_unit(engine, task_id, unit), asyncio.timeout(WAIT_SECONDS):
        await refused(ruler, arbitration_body(), 409, "LEADER_RULING_NOT_OPEN")

    assert _written(await kept(account_db)) == (2, 1, 0, 1)
