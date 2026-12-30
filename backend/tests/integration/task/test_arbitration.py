"""Ruling on a unit in dispute (annotation-arbitration system-design §送出仲裁).

Covers "一次送出整個單位而且不能改" and "沒選完或合不起來就送不出去" of the spec review-arbitration,
"一次裁定的事件先寫採用的再寫兩者皆非" of annotation-history and "最後的答案在定稿那一刻算一次" of
final-answer.

Who may rule is in ``test_arbitration_access.py`` and sending a ruling again in
``test_arbitration_replay.py``. What becomes of the answer is told case by case in
``tests/unit/task/test_final_answer.py``.
"""

from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_list import set_config
from tests.support.annotation_writes import label, output
from tests.support.arbitration import arbitration_body, ruled
from tests.support.failing_writes import failing_commit, writes_of
from tests.support.frozen_settings import default_fragments
from tests.support.review_sending import ONE, TEXT, THREE, TWO, Kept, kept
from tests.support.review_workspace import ARBITRATION
from tests.support.ruling import (
    ENTITIES,
    RELATIONS,
    Court,
    court,
    marked_court,
    span,
    span_key,
)
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

NOTHING_LEFT = {"count": 0, "hasBlocked": False, "next": None}
A, B, NEITHER = "annotator", "reviewer", "neither"
OTHER = {**label("negative"), "decision": "modify", "reason": "one"}
BYPASS = {"decision": "bypass", "reason": "CANARY-reviewer"}


def _stored(answer: dict[str, Any]) -> dict[str, Any]:
    return {
        "kind": answer["outputType"],
        "value": answer["value"],
        "bypassed": answer["bypassed"],
        "bypass_reason": answer["bypassReason"],
    }


def _rulings(now: Kept) -> list[Any]:
    return [each for each in now.events if each.action == "adjudicated"]


# --- what is stored ---------------------------------------------------------------------


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
async def test_a_ruling_settles_the_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, kind: str
) -> None:
    """The vote, the unit, the final answer and the event, all at one time."""
    where = await court(client, account_db, kind=kind, slots=2)
    unit, _ = where.floor.slots
    await where.jia.sent(unit, {ONE: OTHER})
    before = await kept(account_db)

    data = await where.settle(unit, ruled(reason="better"))

    assert data == {"state": "finalized", "actionable": NOTHING_LEFT}
    now = await kept(account_db)
    [vote], [final], [event], [review] = now.votes, now.finals, _rulings(now), now.revisions
    [stored] = [each for each in now.units if each.assignment_id == unit]
    assert (vote.assignment_id, vote.review_revision_id, vote.item_no) == (unit, review.id, 1)
    assert (vote.task_id, vote.run_id) == (stored.task_id, stored.run_id)
    assert (vote.output_key, vote.item_key, vote.choice) == (ONE, "whole", B)
    assert (vote.reason, vote.ruled_by_membership_id) == ("better", where.arbiter.member)
    assert vote.ruled_at == stored.ruled_at == stored.settled_at == final.settled_at
    assert stored.ruled_by_membership_id == where.arbiter.member
    assert (stored.review_version, stored.reviewed_at) == (1, review.submitted_at)
    assert final.payload == {
        "outputs": [_stored(label("negative"))],
        "left_out": [],
        "undecidable_with": [],
        "basis": ["arbitration_reviewer"],
    }
    assert (event.arbitration_vote_id, event.output_key, event.reason) == (vote.id, ONE, "better")
    assert (event.actor_membership_id, event.actor_task_role) == (where.arbiter.member, "reviewer")
    assert (event.occurred_at, event.lead_time_ms) == (vote.ruled_at, 42_000)
    assert event.started_at is not None and event.account_session_id is not None
    assert event.result_snapshot == {"outputs": [_stored(label("negative"))]}
    assert (now.records, now.members, now.tasks) == (before.records, before.members, before.tasks)
    moved = {member for member, at in now.active.items() if at != before.active[member]}
    assert moved == {where.arbiter.member}


async def test_what_could_not_be_decided_does_not_bring_the_annotation_back(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """採 B 不回填原答案, where an annotator may not answer that himself: an arbiter's ruling; the
    project leader's is in ``test_exception_resolution.py``."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    fragments = default_fragments(ONE)
    fragments[ONE]["allow_bypass"] = False
    await set_config(account_db, where.floor.ready.id, output_configs=fragments)
    await where.jia.sent(unit, {ONE: BYPASS})

    data = await where.settle(unit)

    assert data["state"] == "finalized"
    [final] = (await kept(account_db)).finals
    assert final.payload["outputs"] == [_stored(output(ONE, bypassed=True))]


async def test_the_annotators_side_can_have_a_reason_too(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S359] 採 A 也能附理由; the answer did not change, so none is kept in the history."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: OTHER})

    data = await where.settle(unit, ruled(choice=A, reason="語氣是反諷"))

    now = await kept(account_db)
    [event] = _rulings(now)
    assert data["state"] == "finalized"
    assert (event.reason, event.result_snapshot) == ("語氣是反諷", None)
    assert now.finals[0].payload["outputs"] == [_stored(label())]
    assert now.finals[0].payload["basis"] == ["arbitration_annotator"]


async def test_neither_leaves_it_in_dispute(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S360] 兩者皆非記成仲裁定案: one event, from whose vote it can be told."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: OTHER})

    data = await where.settle(unit, ruled(choice=NEITHER))

    now = await kept(account_db)
    [event], [vote], [stored] = _rulings(now), now.votes, now.units
    assert data == {"state": "disputed", "actionable": NOTHING_LEFT}
    assert (event.arbitration_vote_id, event.result_snapshot) == (vote.id, None)
    assert vote.choice == NEITHER
    assert (stored.ruled_at, stored.settled_at) == (vote.ruled_at, None)
    assert now.finals == []


async def test_what_was_taken_is_written_before_what_was_left(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 採用與兩者皆非混在一起; the list shows the last one as the last action."""
    where = await court(client, account_db, outputs=THREE)
    [unit] = where.floor.slots
    changed = {**output(TEXT, {"text": "another"}), "decision": "modify"}
    await where.jia.sent(unit, {ONE: OTHER, TWO: BYPASS, TEXT: changed})

    await where.settle(
        unit,
        ruled(TEXT, choice=A),
        ruled(ONE, choice=NEITHER),
        ruled(TWO, choice=B),
    )

    now = await kept(account_db)
    events = _rulings(now)
    assert [(each.item_no, each.output_key, each.choice) for each in now.votes] == [
        (1, ONE, NEITHER),
        (2, TWO, B),
        (3, TEXT, A),
    ]
    assert [each.output_key for each in events] == [TWO, TEXT, ONE]
    assert [each.event_no for each in events] == sorted(each.event_no for each in events)
    assert len({each.occurred_at for each in events}) == 1
    assert [each.started_at is not None for each in events] == [True, False, False]
    assert [each.lead_time_ms for each in events] == [42_000, None, None]


async def test_one_ruling_keeps_the_answer_once_per_output_type(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S484] 一次裁定每種輸出類型只存一份快照: four items of the entities, A, B, B and
    neither, and one label, A."""
    ann, bob, rome, today, met = (span(text) for text in ("Ann", "Bob", "Rome", "today", "met"))
    mine = [output(ENTITIES, {"spans": [ann, bob, rome, today, met]}), label()]
    where = await marked_court(client, account_db, [mine])
    [unit] = where.floor.slots
    fewer = {**output(ENTITIES, {"spans": [met]}), "decision": "modify"}
    await where.jia.sent(unit, {ENTITIES: fewer, ONE: OTHER})

    await where.settle(
        unit,
        ruled(ENTITIES, span_key(ann), A),
        ruled(ENTITIES, span_key(bob), B),
        ruled(ENTITIES, span_key(rome), B),
        ruled(ENTITIES, span_key(today), NEITHER),
        ruled(ONE, choice=A),
    )

    now = await kept(account_db)
    events = {each.arbitration_vote_id: each.result_snapshot for each in _rulings(now)}
    snapshots = [(each.item_no, events[each.id]) for each in now.votes if events[each.id]]
    # Both that were taken away are gone, and what nobody took yet is what it was.
    after = [_stored(output(ENTITIES, {"spans": [ann, today, met]})), _stored(label())]
    assert len(events) == 5
    assert snapshots == [(3, {"outputs": after})]


async def test_hundreds_of_items_keep_one_answer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 一次裁定很多項只存一份."""
    names = [span(f"word {number}", placed=False) for number in range(500)]
    old, new = names[:250], names[250:]
    where = await marked_court(client, account_db, [[output(ENTITIES, {"spans": old}), label()]])
    [unit] = where.floor.slots
    corrected = {**output(ENTITIES, {"spans": new}), "decision": "modify"}
    await where.jia.sent(unit, {ENTITIES: corrected, ONE: OTHER})
    choices = [B] * 400 + [A] * 99 + [NEITHER]

    data = await where.settle(
        unit,
        ruled(ONE, choice=A),
        *(
            ruled(ENTITIES, span_key(each), choice)
            for each, choice in zip(names, choices, strict=True)
        ),
    )

    now = await kept(account_db)
    events = _rulings(now)
    [snapshot] = [each for each in events if each.result_snapshot is not None]
    [last] = [vote for vote in now.votes if vote.id == snapshot.arbitration_vote_id]
    assert (data["state"], len(events), len(now.votes)) == ("disputed", 501, 501)
    assert (last.item_no, last.choice) == (400, B)
    assert snapshot.result_snapshot["outputs"] == [
        _stored(output(ENTITIES, {"spans": names[250:400]})),
        _stored(label()),
    ]


async def test_the_final_answer_is_kept_once_and_only_of_a_ruling(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 定稿時恰存一份: settled by a ruling, left in dispute, and accepted at once."""
    where = await court(client, account_db, slots=3)
    settled, left, accepted = where.floor.slots
    for unit in (settled, left):
        await where.jia.sent(unit, {ONE: OTHER})
    await where.jia.sent(accepted)

    await where.settle(settled)
    await where.settle(left, ruled(choice=NEITHER))
    [final] = (await kept(account_db)).finals
    payload = final.payload
    await where.settle(settled)
    await where.arbiter.unit(settled)

    now = await kept(account_db)
    assert [(each.assignment_id, each.payload) for each in now.finals] == [(settled, payload)]


async def test_a_relation_that_leaves_has_no_event_of_its_own(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 關係跟著實體不列入 (1), as it is stored: it is told in the final answer alone."""
    ann, bob = span("Ann"), span("Bob")
    ends = [{key: each[key] for key in ("text", "start", "end")} for each in (ann, bob)]
    word = {"text": "met", "start": 4, "end": 7}
    relation = {"subject": ends[0], "relation": word, "object": ends[1]}
    mine = [output(ENTITIES, {"spans": [ann, bob]}), output(RELATIONS, {"triples": [relation]})]
    where = await marked_court(client, account_db, [mine])
    [unit] = where.floor.slots
    fewer = {**output(ENTITIES, {"spans": [ann]}), "decision": "modify"}
    await where.jia.sent(unit, {ENTITIES: fewer})

    data = await where.settle(unit, ruled(ENTITIES, span_key(bob), B))

    now = await kept(account_db)
    [event], [final] = _rulings(now), now.finals
    assert data["state"] == "finalized"
    assert final.payload["left_out"] == [{"output_key": RELATIONS, "relation": relation}]
    assert [each["value"] for each in final.payload["outputs"]] == [
        {"spans": [ann]},
        {"triples": []},
    ]
    assert (event.output_key, event.result_snapshot["outputs"]) == (
        ENTITIES,
        final.payload["outputs"],
    )


# --- what is refused --------------------------------------------------------------------


async def _refused(where: Court, db: AsyncSession, unit: Any, *items: dict[str, Any]) -> Any:
    """Send rulings that do not fit; return what is wrong after checking that nothing is there."""
    before = (await kept(db)).written()
    response = await where.rule(unit, *items)
    body = assert_status(response, 400, "ARBITRATION_INVALID")
    assert body["data"] is None
    assert all(each["message"] and each["location"] == "body" for each in body["errors"])
    for word in ("CANARY", "Bob", "emotion", "target"):
        assert word not in response.text
    assert (await kept(db)).written() == before
    return [(each["field"], each["code"]) for each in body["errors"]]


async def test_every_item_has_to_be_decided(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 未全數裁定不得送出 (04-02-S252), what is sent past the page."""
    where = await court(client, account_db, outputs=THREE)
    [unit] = where.floor.slots
    await where.jia.sent(unit, dict.fromkeys(THREE, BYPASS))
    first, second, third = (ruled(kind) for kind in THREE)

    one = await _refused(where, account_db, unit, first, second, third | {"choice": None})
    two = await _refused(
        where, account_db, unit, third | {"choice": None}, second, first | {"choice": None}
    )

    assert one == [("items.2", "ruling_required")]
    assert two == [("items.0", "ruling_required"), ("items.2", "ruling_required")]


async def test_what_does_not_fit_together_is_named_by_its_place(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 合起來不成立就擋下仲裁; 有兩者皆非時只查選了的 (04-02-S472, the platform)."""
    bob, longer = span("Bob"), span("Bob in")
    many = [["emotion"], ["surprise"]]
    options = [{"id": name, "name": name, "children": []} for name in ("emotion", "surprise", "x")]
    tags = {"label_options": options, "max_selections": 2}
    mine = [output(ENTITIES, {"spans": [bob]}), output(TWO, {"paths": many})]
    where = await marked_court(client, account_db, [mine] * 4, settings={TWO: tags})
    corrected = {**output(ENTITIES, {"spans": [longer]}), "decision": "modify"}
    others = {**output(TWO, {"paths": [["emotion"], ["x"]]}), "decision": "modify"}
    for unit in where.floor.slots:
        await where.jia.sent(unit, {ENTITIES: corrected, TWO: others})

    def choices(first: str, second: str, third: str, fourth: str) -> list[dict[str, Any]]:
        return [
            ruled(TWO, '["x"]', fourth),
            ruled(ENTITIES, span_key(bob), first),
            ruled(TWO, '["surprise"]', third),
            ruled(ENTITIES, span_key(longer), second),
        ]

    unit, *fitting = where.floor.slots
    assert await _refused(where, account_db, unit, *choices(A, B, B, B)) == [
        ("items.1", "overlap"),
        ("items.3", "overlap"),
    ]
    assert await _refused(where, account_db, unit, *choices(B, B, A, B)) == [
        ("items.0", "too_many"),
        ("items.2", "too_many"),
    ]
    for each, picked in zip(fitting, ((NEITHER, B, B, B), (A,) * 4, (B,) * 4), strict=True):
        assert (await where.rule(each, *choices(*picked))).status_code == 200


async def test_the_items_have_to_be_those_in_dispute(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """Scenario: 項目對不上時不寫入."""
    where = await court(client, account_db, outputs=(ONE, TWO))
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: OTHER, TWO: BYPASS})
    one, two = ruled(ONE), ruled(TWO)
    before = (await kept(account_db)).written()

    told = {}
    for name, items in {
        "missing": [one],
        "one more": [one, two, ruled(TEXT)],
        "twice": [one, two, one],
        "unknown": [one, two | {"itemKey": "CANARY-key"}],
    }.items():
        response = await where.rule(unit, *items)
        refused = assert_status(response, 422, "VALIDATION_FAILED")
        assert "CANARY" not in response.text
        told[name] = [(each["field"], each["code"]) for each in refused["errors"]]

    assert told == {
        "missing": [("items", "required")],
        "one more": [("items.2.itemKey", "unknown_option")],
        "twice": [("items.2.itemKey", "duplicate")],
        "unknown": [("items.1.itemKey", "unknown_option"), ("items", "required")],
    }
    assert (await kept(account_db)).written() == before
    assert "CANARY-key" not in caplog.text


# --- when something fails ---------------------------------------------------------------


async def test_a_failure_on_the_way_leaves_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 裁定途中失敗時什麼都不留: every write in turn, then the commit."""
    where = await court(client, account_db, slots=2)
    counted, unit = where.floor.slots
    engine = app.state.engine.sync_engine
    for each in where.floor.slots:
        await where.jia.sent(each, {ONE: OTHER})
    with writes_of(engine) as writes:
        await where.settle(counted, ruled(reason="CANARY-reason"))
    before = (await kept(account_db)).written()
    body = arbitration_body([ruled(reason="CANARY-reason")])

    async def fails() -> None:
        response = await where.arbiter.ask(ARBITRATION, unit=unit, content=body)
        assert_status(response, 500, "INTERNAL_ERROR")
        assert "CANARY" not in response.text
        assert (await kept(account_db)).written() == before

    assert writes == [
        "task",
        "task_membership",
        "annotation_review_unit",
        "annotation_arbitration_vote",
        "annotation_review_unit",
        "annotation_final_answer",
        "annotation_history_event",
    ]
    for place in range(1, len(writes) + 1):
        with writes_of(engine, fail_at=place):
            await fails()
    with failing_commit(engine):
        await fails()

    assert (await where.settle(unit))["state"] == "finalized"
