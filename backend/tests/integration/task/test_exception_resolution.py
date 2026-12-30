"""Resolving what an arbiter took neither side of (spec exception-pool "一次確認全部寫入或什麼都不
留", "收尾之後換到下一項"; final-exceptions system-design §確認處置).

What is refused is in ``test_exception_refusals.py``, sending one again and coming second in
``test_exception_replay.py``. What becomes of the answer is told case by case in
``tests/unit/task/test_final_answer.py``.
"""

from collections.abc import Sequence
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.tasks import add_membership
from tests.support.annotation_list import set_config
from tests.support.annotation_writes import label
from tests.support.exceptions import (
    ANN,
    BOB,
    ITEM,
    ROME,
    Leader,
    answered,
    leader_of,
    leave_open,
)
from tests.support.failing_writes import failing_commit, writes_of
from tests.support.frozen_settings import default_fragments
from tests.support.review_sending import ONE, TEXT, THREE, TWO, Kept, kept
from tests.support.ruling import ENTITIES, RELATIONS, Court, court, marked_court, span
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

A, B, NEITHER, OWN, OUT = "annotator", "reviewer", "neither", "custom", "exclude"
OTHER = {**label("negative"), "decision": "modify", "reason": "one"}
BYPASS = {"decision": "bypass", "reason": "CANARY-reviewer"}
OFFICIAL = "official_run"


def _made(now: Kept) -> list[Any]:
    """Return the events of the resolutions, in the order they were written."""
    return [each for each in now.events if each.action in ("exception_resolved", "excluded")]


def _final(now: Kept, kind: str) -> Any:
    """Return the final answer to an output type of the only unit that has one."""
    [final] = now.finals
    [found] = [each for each in final.payload["outputs"] if each["kind"] == kind]
    return found


async def _one(
    client: httpx.AsyncClient, db: AsyncSession, review: dict[str, Any] = OTHER, **how: Any
) -> tuple[Court, Leader, str]:
    """Return a run with one exception in its first unit, the leader and the exception."""
    where = await court(client, db, **how)
    unit = where.floor.slots[0]
    await where.jia.sent(unit, {ONE: review})
    await leave_open(where, unit, 0)
    leader = leader_of(where.floor)
    [item] = await leader.ids()
    return where, leader, item


# --- what is stored ---------------------------------------------------------------------


@pytest.mark.parametrize("kind", ["dry_run", OFFICIAL])
async def test_the_last_one_settles_the_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, kind: str
) -> None:
    """[04-02-S269] 全數收尾後定稿: the resolution, the unit, the answer and the event, all at one
    time; the votes and everything else stay as they are."""
    where, leader, item = await _one(client, account_db, kind=kind, slots=2)
    before = await kept(account_db)

    data = await leader.resolve(item, B, reason="better")

    assert data == {"pendingCount": 0, "nextId": None, "hasBlocked": False}
    now = await kept(account_db)
    [made], [vote], [final], [event] = now.resolutions, now.votes, now.finals, _made(now)
    [unit] = [each for each in now.units if each.assignment_id == made.assignment_id]
    assert (made.vote_id, made.batch_no, made.action, made.reason) == (vote.id, 1, B, "better")
    assert (made.task_id, made.run_id) == (unit.task_id, unit.run_id)
    assert made.custom_answer is None
    assert event.exception_resolution_id == made.id
    assert (event.action, event.actor_task_role) == ("exception_resolved", "project_leader")
    assert (event.output_key, event.reason, event.lead_time_ms) == (ONE, "better", 42_000)
    assert made.resolved_at == unit.settled_at == final.settled_at == event.occurred_at
    assert final.payload["basis"] == ["exception_reviewer"]
    assert _final(now, ONE)["value"] == label("negative")["value"]
    assert now.votes[0].choice == NEITHER
    assert (now.records, now.members, now.tasks) == (before.records, before.members, before.tasks)
    assert where.arbiter.member != made.resolved_by_membership_id


async def test_what_could_not_be_decided_does_not_bring_the_annotation_back(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S251] 採 B 不回填原答案, (2): where an annotator may not answer that himself."""
    where, leader, item = await _one(client, account_db, BYPASS)
    fragments = default_fragments(ONE)
    fragments[ONE]["allow_bypass"] = False
    await set_config(account_db, where.floor.ready.id, output_configs=fragments)

    await leader.resolve(item, B)

    stored = _final(await kept(account_db), ONE)
    assert (stored["value"], stored["bypassed"]) == (None, True)


@pytest.mark.parametrize(
    ("action", "own", "wanted"),
    [
        (A, None, (label()["value"], False)),
        (B, None, (label("negative")["value"], False)),
        (OWN, label("neutral")["value"], (label("neutral")["value"], False)),
        (OUT, None, (None, False)),
    ],
)
async def test_there_is_nowhere_to_go_from_here(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    action: str,
    own: Any,
    wanted: tuple[Any, bool],
) -> None:
    """[04-02-S256] 例外池是最後一道, each of the four ways: it is in no list any more and cannot be
    resolved again."""
    where, leader, item = await _one(client, account_db, kind=OFFICIAL)

    await leader.resolve(item, action, own=own)

    now = await kept(account_db)
    stored = _final(now, ONE)
    assert (stored["value"], stored["bypassed"]) == wanted
    assert await leader.ids() == []
    assert (await where.arbiter.unit(where.floor.slots[0]))["state"] == "finalized"
    again = await leader.send(item, A, revision=1)
    assert_status(again, 409, "EXCEPTION_ALREADY_RESOLVED")
    assert_status(await leader.ask(ITEM, item=item), 409, "EXCEPTION_ALREADY_RESOLVED")
    assert (await kept(account_db)).written() == now.written()
    left_out = {"item": None, "output_key": ONE, "only_reviewer": False}
    assert now.finals[0].payload.get("excluded", []) == ([left_out] if action == OUT else [])


async def test_a_unit_is_settled_with_its_last_exception_alone(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 全數收尾後定稿; 收尾定稿時恰存一份: nothing final after the first of two, one
    after the second, which leaves an item out."""
    where = await court(client, account_db, outputs=THREE)
    [unit] = where.floor.slots
    await where.jia.sent(unit, dict.fromkeys(THREE, BYPASS))
    await leave_open(where, unit, 0, 2)
    leader = leader_of(where.floor)
    first, second = await leader.ids()

    data = await leader.resolve(first, A)
    between = await kept(account_db)
    await leader.resolve(second, OUT)
    now = await kept(account_db)

    assert data == {"pendingCount": 1, "nextId": second, "hasBlocked": False}
    assert (between.finals, between.units[0].settled_at) == ([], None)
    assert [each["value"] is None for each in now.finals[0].payload["outputs"]] == [
        *(False, False, True)
    ]
    assert [each.batch_no for each in now.resolutions] == [1, 2]
    assert now.units[0].settled_at is not None


# --- an answer of his own -----------------------------------------------------------------


def _relation(word: str, at: str = "Ann") -> dict[str, Any]:
    parts = {name: span(text) for name, text in (("subject", at), ("relation", "met"))}
    whole = {**parts, "object": span(word)}
    return {name: {k: v for k, v in part.items() if k != "label"} for name, part in whole.items()}


TODAY = span("today")
MANY = (
    answered(ENTITIES, {"spans": [ANN, BOB, ROME]}),
    answered(
        RELATIONS,
        {"triples": [_relation("Bob"), _relation("Bob", "Rome"), _relation("Rome")]},
    ),
)


async def _three(client: httpx.AsyncClient, db: AsyncSession, *left: int) -> tuple[Court, Leader]:
    """Return an official unit with three entities and one relation in dispute; ``left`` are open.

    The reviewer took "Bob" away, gave "Rome" another type and took one relation with "Bob" away.
    """
    target = {"name": "target", "color": "#6366F1"}
    place = {"name": "place", "color": "#6366F1"}
    settings = {ENTITIES: {"entities": [target, place]}}
    where = await marked_court(client, db, [MANY], kind=OFFICIAL, settings=settings)
    [unit] = where.floor.slots
    changed = {
        ENTITIES: answered(ENTITIES, {"spans": [ANN, ROME | {"label": "place"}]}),
        RELATIONS: answered(RELATIONS, {"triples": [_relation("Bob"), _relation("Rome")]}),
    }
    more = {"decision": "modify", "reason": "made up"}
    await where.jia.sent(unit, {kind: each | more for kind, each in changed.items()})
    await leave_open(where, unit, *left)
    return where, leader_of(where.floor)


async def test_an_answer_of_his_own_replaces_what_was_decided(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S356] 自訂答案取代已經定案的項目: of three entities the arbiter decided one, he
    himself one before, and one is open; two of three relations use one his answer does not have."""
    _, leader = await _three(client, account_db, 1, 2)
    first, second = await leader.ids()
    await leader.resolve(first, B)
    before = await kept(account_db)
    mine = {"spans": [ANN, ROME | {"label": "place"}]}

    await leader.resolve(second, OWN, own=mine, reason="mine")

    now = await kept(account_db)
    assert _final(now, ENTITIES)["value"] == mine
    assert _final(now, RELATIONS)["value"] == {"triples": [_relation("Rome")]}
    payload = now.finals[0].payload
    assert [each["relation"] for each in payload["left_out"]] == [
        *(_relation("Bob"), _relation("Bob", "Rome"))
    ]
    assert payload["basis"] == ["arbitration_annotator", "exception_custom"]
    events = _made(now)[len(_made(before)) :]
    assert [(each.action, each.output_key, each.reason) for each in events] == [
        ("exception_resolved", ENTITIES, "mine")
    ] * 3
    batch = now.resolutions[len(before.resolutions) :]
    assert {each.batch_no for each in batch} == {2}
    assert [each.vote_id for each in batch if each.custom_answer] == [now.votes[2].id]
    # What there was before is still there, word for word.
    assert now.written()[1] == before.written()[1]
    assert now.resolutions[0].id == before.resolutions[0].id
    assert _made(now)[0].id == _made(before)[0].id


async def test_an_answer_of_his_own_resolves_the_whole_output_type(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S362] 自訂答案一併收尾同一類型的項目: three entities at once; the relation stays."""
    where, leader = await _three(client, account_db, 0, 1, 2, 3)
    _, second, _, relation = await leader.ids()
    mine = {"spans": [ANN, TODAY]}

    data = await leader.resolve(second, OWN, own=mine)

    now = await kept(account_db)
    assert data == {"pendingCount": 1, "nextId": relation, "hasBlocked": False}
    assert await leader.ids() == [relation]
    assert (len(now.resolutions), len(_made(now)), now.finals) == (3, 3, [])
    told = await leader.item(relation)
    assert told["settledCustom"] == [{"outputType": ENTITIES, "value": mine, "bypassed": False}]
    assert (await where.arbiter.unit(where.floor.slots[0]))["state"] == "disputed"


async def test_an_answer_of_his_own_can_be_undecidable(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S479] 自訂答案可以是無法判定, with neither reason."""
    _, leader, item = await _one(client, account_db, kind=OFFICIAL)

    await leader.resolve(item, OWN, own={})

    now = await kept(account_db)
    stored = _final(now, ONE)
    assert (stored["value"], stored["bypassed"], stored["bypass_reason"]) == (None, True, "")
    assert _made(now)[0].result_snapshot["outputs"] == [stored]


# --- the history --------------------------------------------------------------------------


async def test_one_confirmation_keeps_one_answer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S485] 一次處置每種輸出類型只存一份快照, what is stored: his own answer once, with the
    last of its three; none with the annotator's side, nor with what was left out."""
    _, leader = await _three(client, account_db, 0, 1, 2, 3)
    seen: list[list[bool]] = []
    ids = await leader.ids()

    async def then(item: str, action: str, own: Any = None) -> None:
        before = len(_made(await kept(account_db)))
        await leader.resolve(item, action, own=own)
        made = _made(await kept(account_db))[before:]
        seen.append([each.result_snapshot is not None for each in made])

    await then(ids[3], A)
    await then(ids[0], OWN, {"spans": [TODAY]})

    assert seen == [[False], [False, False, True]]
    last = _made(await kept(account_db))[-1].result_snapshot
    assert last["outputs"][0]["value"] == {"spans": [TODAY]}
    # As the answer is after all of it, relations that left with their entities included.
    assert last["outputs"][1]["value"] == {"triples": []}


@pytest.mark.parametrize(
    ("actions", "wanted"),
    [
        ([A], [("exception_resolved", False)]),
        ([B], [("exception_resolved", True)]),
        ([OUT], [("excluded", False)]),
        (
            [OUT, B, A],
            [("excluded", False), ("exception_resolved", True), ("exception_resolved", False)],
        ),
    ],
)
async def test_what_changed_nothing_keeps_no_answer(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    actions: Sequence[str],
    wanted: list[tuple[str, bool]],
) -> None:
    """The same scenario, one item at a time; the answer of an output type that was left out as a
    whole is empty in a later one, which the history takes."""
    where = await court(client, account_db, outputs=THREE)
    [unit] = where.floor.slots
    changed = {ONE: OTHER, TWO: BYPASS, TEXT: BYPASS}
    await where.jia.sent(unit, changed)
    await leave_open(where, unit, *range(len(actions)))
    leader = leader_of(where.floor)

    for item, action in zip(await leader.ids(), actions, strict=True):
        await leader.resolve(item, action)

    made = _made(await kept(account_db))
    assert [(each.action, each.result_snapshot is not None) for each in made] == wanted
    if len(actions) == 3:
        outputs = made[1].result_snapshot["outputs"]
        assert [(each["value"], each["bypassed"]) for each in outputs][:2] == [
            *((None, False), (None, True))
        ]


async def test_the_answer_there_is_already_keeps_none(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    _, leader, item = await _one(client, account_db, kind=OFFICIAL)

    await leader.resolve(item, OWN, own=label()["value"])

    now = await kept(account_db)
    assert [each.result_snapshot for each in _made(now)] == [None]
    assert now.finals[0].payload["basis"] == ["exception_custom"]


async def test_a_score_that_was_left_out_is_missing_later_on(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """An answer without one of its dimensions can be kept, but only after that was left out."""
    kind = "multi_dimension"
    names = [each["name"] for each in default_fragments(kind)[kind]["dimensions"]]
    scores = {"scores": [{"dimension": name, "value": 2} for name in names]}
    other = {"scores": [{"dimension": name, "value": 3} for name in names]}
    where = await marked_court(client, account_db, [[answered(kind, scores)]])
    [unit] = where.floor.slots
    await where.jia.sent(
        unit, {kind: {**answered(kind, other), "decision": "modify", "reason": "x"}}
    )
    await leave_open(where, unit, *range(len(names)))
    leader = leader_of(where.floor)

    for number, item in enumerate(await leader.ids()):
        await leader.resolve(item, OUT if number == 0 else B)

    now = await kept(account_db)
    left = {"scores": other["scores"][1:]}
    assert _final(now, kind)["value"] == left
    assert _made(now)[-1].result_snapshot["outputs"][0]["value"] == left


# --- who, and where he goes on --------------------------------------------------------------


async def test_a_leader_who_had_a_part_in_the_unit_resolves_it_too(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S487] 當事的專案負責人照樣能處置: the annotator, the reviewer and the arbiter who took
    neither side; the event says that he acted as the project leader."""
    db = account_db
    where = await court(client, db, slots=3)
    floor = where.floor
    for unit in floor.slots:
        await where.jia.sent(unit, {ONE: OTHER})
        await leave_open(where, unit, 0)
    parties = (floor.annotators[0], where.jia.who, where.arbiter)
    for party in parties:
        user = await floor.user_of(party.member)
        added = await add_membership(
            db, task_id=floor.ready.id, user_id=user, task_role="project_leader"
        )
        await db.commit()
        himself = Leader(floor, party.browser)
        await himself.resolve((await himself.ids())[0], B)
        mine = [e for e in (await kept(db)).events if e.actor_membership_id == added.id]
        assert [(each.action, each.actor_task_role) for each in mine] == [
            ("exception_resolved", "project_leader")
        ]

    assert await leader_of(floor).ids() == []


async def test_the_same_unit_comes_first_and_then_the_list(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 先同一個單位再照順序: from the first of the second unit to the end; the last
    one is of an item he still has to annotate himself."""
    where = await court(client, account_db, outputs=(ONE, TWO), slots=3)
    first, second, third = where.floor.slots
    for unit, left in ((first, (0, 1)), (second, (0, 1)), (third, (0,))):
        await where.jia.sent(unit, dict.fromkeys((ONE, TWO), BYPASS))
        await leave_open(where, unit, *left)
    leader = leader_of(where.floor)
    await leader.owes(third)
    [one, two, three, four, five] = await leader.ids()

    told, item = [], three
    while item is not None:
        told.append(await leader.resolve(item))
        item = told[-1]["nextId"]

    assert [each["nextId"] for each in told] == [four, one, two, None]
    assert [(each["pendingCount"], each["hasBlocked"]) for each in told] == [
        *((4, False), (3, False), (2, False), (1, True))
    ]
    assert await leader.ids() == [five]


# --- when something fails ------------------------------------------------------------------


async def test_a_failure_on_the_way_leaves_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 收尾途中失敗時什麼都不留: every write in turn, then the commit."""
    where = await court(client, account_db, slots=2, kind=OFFICIAL)
    engine = app.state.engine.sync_engine
    for unit in where.floor.slots:
        await where.jia.sent(unit, {ONE: OTHER})
        await leave_open(where, unit, 0)
    leader = leader_of(where.floor)
    counted, item = await leader.ids()
    mine = label("neutral")["value"]
    with writes_of(engine) as writes:
        await leader.resolve(counted, OWN, own=mine, reason="CANARY-reason")
    before = (await kept(account_db)).written()

    async def fails() -> None:
        response = await leader.send(item, OWN, own=mine, reason="CANARY-reason", revision=0)
        assert_status(response, 500, "INTERNAL_ERROR")
        assert "CANARY" not in response.text
        assert (await kept(account_db)).written() == before

    assert writes == [
        "task",
        "task_membership",
        "annotation_review_unit",
        "annotation_exception_resolution",
        "annotation_review_unit",
        "annotation_final_answer",
        "annotation_history_event",
    ]
    for place in range(1, len(writes) + 1):
        with writes_of(engine, fail_at=place):
            await fails()
    with failing_commit(engine):
        await fails()

    assert (await leader.resolve(item, OWN, own=mine))["pendingCount"] == 0
