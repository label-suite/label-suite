"""Sending the same resolution again, and deciding on what is not there any more.

Spec exception-pool "重送得到同一個結果", "看到的不是現在的樣子就不寫入"; final-exceptions E5, E6.

Two who are really there at the same time are in ``test_exception_race.py``.
"""

import json
from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskMembership
from tests.support.annotation_list import ok_data
from tests.support.annotation_writes import label
from tests.support.closing import assert_last_action_replays, run_state
from tests.support.exceptions import (
    ANN,
    BOB,
    ITEM,
    MARKED,
    RELATION,
    RESOLUTION,
    ROME,
    Leader,
    another_leader,
    answered,
    leader_of,
    leave_open,
    resolution_body,
)
from tests.support.lifecycle import closure, send_closure
from tests.support.review_sending import ONE, THREE, kept, running_of
from tests.support.ruling import ENTITIES, RELATIONS, Court, court, marked_court
from tests.support.task_authz import assert_status
from tests.support.task_lock import held_task, start_waiting, touch

pytestmark = pytest.mark.integration

A, B, OWN, OUT = "annotator", "reviewer", "custom", "exclude"
BYPASS = {"decision": "bypass", "reason": "cannot tell"}
OFFICIAL = "official_run"
RESOLVED, MOVED = "EXCEPTION_ALREADY_RESOLVED", "EXCEPTION_ENTITIES_CHANGED"


async def _three(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Court, Leader]:
    """Return a unit with an exception of each of three output types."""
    where = await court(client, db, outputs=THREE, **how)
    unit = where.floor.slots[0]
    await where.jia.sent(unit, dict.fromkeys(THREE, BYPASS))
    await leave_open(where, unit, 0, 1, 2)
    return where, leader_of(where.floor)


@pytest.mark.parametrize("kind", ["dry_run", OFFICIAL])
async def test_the_resolution_that_ended_the_run_can_be_sent_again(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, kind: Any
) -> None:
    """Scenario: 自訂答案重送不會多寫一批, where it settled the unit and ended the round, or came
    before the end."""
    where = await court(audit_client, audit_db, kind=kind)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: BYPASS})
    await leave_open(where, unit, 0)
    leader = leader_of(where.floor)
    [item] = await leader.ids()
    running = await running_of(audit_db, where.floor)
    body = resolution_body(A, 0, reason="why")

    async def send() -> dict[str, Any]:
        return ok_data(await leader.ask(RESOLUTION, item=item, content=body))

    async def completed() -> None:
        done = await send_closure(leader.browser, where.floor.ready.id, closure("completed"))
        assert done.status_code == 201, done.text

    told = await assert_last_action_replays(
        audit_db, running, send, ended=completed if kind == OFFICIAL else None
    )
    before = (await kept(audit_db)).written()
    assert await send() == told == {"pendingCount": 0, "nextId": None, "hasBlocked": False}

    now = await kept(audit_db)
    assert (now.written(), len(now.resolutions)) == (before, 1)
    assert (await run_state(audit_db, running)).status == (
        "waiting_iaa_confirmation" if kind == "dry_run" else "completed"
    )


async def test_an_answer_of_his_own_is_written_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S358] 自訂答案重送不會多寫一批: three items, sent again with another time; another
    reason is another decision, which comes too late."""
    where = await marked_court(client, account_db, [MARKED], kind=OFFICIAL)
    [unit] = where.floor.slots
    review = answered(ENTITIES, {"spans": [ROME]}) | {"decision": "modify", "reason": "x"}
    await where.jia.sent(unit, {ENTITIES: review, RELATIONS: BYPASS})
    await leave_open(where, unit, 0, 1, 2, 3)
    leader = leader_of(where.floor)
    item = (await leader.ids())[1]
    own = {"value": {"spans": [ANN]}, "bypassed": False}
    body = resolution_body(OWN, 0, reason="mine", customAnswer=own)
    first = ok_data(await leader.ask(RESOLUTION, item=item, content=body))
    before = await kept(account_db)

    later = body | {"startedAt": "2026-12-20T01:00:00.000Z", "leadTimeMs": None}
    again = ok_data(await leader.ask(RESOLUTION, item=item, content=later))
    other = await leader.ask(RESOLUTION, item=item, content=body | {"reason": "another"})

    assert again == first
    assert_status(other, 409, RESOLVED)
    assert (await kept(account_db)).written() == before.written()
    assert len(before.resolutions) == 3


async def test_what_somebody_else_resolved_in_between_does_not_matter(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """Scenario: 中間有別人的處置時重送仍認得: his is the second of three and then not the last; the
    same content of somebody else is no repeat. What finds it is told to nobody."""
    where, leader = await _three(client, account_db, kind=OFFICIAL)
    another = await another_leader(where)
    one, two, three = await leader.ids()
    await another.resolve(one, A)
    mine = {"revision": 0, "own": {"text": "mine"}, "reason": "CANARY-why"}

    first = await leader.send(three, OWN, **mine)
    before = [await kept(account_db)]
    again = await leader.send(three, OWN, **mine)
    await another.resolve(two, OUT)
    before.append(await kept(account_db))
    last = await leader.send(three, OWN, **mine)
    theirs = await another.send(three, OWN, **mine)

    assert [ok_data(each)["pendingCount"] for each in (first, again, last)] == [1, 1, 0]
    assert (await kept(account_db)).written() == before[1].written()
    assert len(before[0].resolutions) == 2
    assert_status(theirs, 409, RESOLVED)
    digests = {each.request_digest for each in before[1].resolutions}
    assert len(digests) == 3
    for text in (first.text, last.text, theirs.text, caplog.text):
        assert not any(digest in text for digest in digests)
        assert "CANARY" not in text


async def test_he_is_known_by_his_account(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Whoever was removed and leads the task again sends the same request, not another one."""
    db = account_db
    where, leader = await _three(client, db)
    another = await another_leader(where)
    [one, *_] = await leader.ids()
    await another.resolve(one, B, revision=0)
    member = TaskMembership
    await db.execute(
        update(member)
        .where(member.user_id == where.arbiter.user_id, member.task_role == "project_leader")
        .values(membership_status="removed")
    )
    await db.commit()
    assert_status(await another.send(one, B, revision=0), 404, "NOT_FOUND")
    await another_leader(where)

    assert ok_data(await another.send(one, B, revision=0))["pendingCount"] == 2
    assert len((await kept(db)).resolutions) == 1


@pytest.mark.parametrize("changed", ["resolution", "action", "answer"])
async def test_the_repeat_is_found_under_the_lock_too(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine, changed: str
) -> None:
    """Two of the same request wait for the task together: one writes and both get its result. Any
    other content comes too late."""
    where, leader = await _three(client, account_db, kind=OFFICIAL)
    item = (await leader.ids())[2]
    own = {"value": {"text": "mine"}, "bypassed": False}
    body = resolution_body(OWN, 0, customAnswer=own)
    other = {
        "resolution": body,
        "action": resolution_body(A, 0),
        "answer": resolution_body(OWN, 0, customAnswer=own | {"value": {"text": "other"}}),
    }[changed]

    async with held_task(migrated_engine, touch(where.floor.ready.id)):
        sent = [
            await start_waiting(migrated_engine, leader.ask(RESOLUTION, item=item, content=content))
            for content in (body, other)
        ]
    told = [await each for each in sent]

    assert len((await kept(account_db)).resolutions) == 1
    codes = sorted(each.status_code for each in told)
    assert codes == ([200, 200] if changed == "resolution" else [200, 409])


async def test_the_two_ways_it_can_have_changed_are_told_apart(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 兩種變動分得開, the first two and the last: the item itself, another of the output
    type he wants to answer himself, and one that has nothing to do with it."""
    where = await marked_court(client, account_db, [MARKED] * 3, kind=OFFICIAL)
    review = answered(ENTITIES, {"spans": [ANN, ROME]}) | {"decision": "modify", "reason": "x"}
    leader = leader_of(where.floor)
    another = await another_leader(where)
    seen = []
    for number, unit in enumerate(where.floor.slots):
        await where.jia.sent(unit, {ENTITIES: review, RELATIONS: BYPASS})
        await leave_open(where, unit, 0, 1, 2)
        of_bob, of_rome, relations = await leader.ids(unit)
        mine, theirs, how = (
            (of_bob, of_bob, {"action": A}),
            (of_bob, of_rome, {"action": OWN, "own": {"spans": [ANN]}}),
            (of_bob, relations, {"action": B}),
        )[number]
        await another.resolve(theirs, B)
        before = (await kept(account_db)).written()
        response = await leader.send(mine, **how, revision=0)
        seen.append((response.status_code, response.json()["code"]))
        if response.status_code != 200:
            assert (await kept(account_db)).written() == before

    assert seen[:2] == [(409, RESOLVED)] * 2
    assert seen[2][0] == 200


def _to(end: dict[str, Any]) -> dict[str, Any]:
    part = {name: value for name, value in end.items() if name != "label"}
    return {"triples": [RELATION | {"object": part}]}


async def test_an_entity_he_used_is_gone(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 兩種變動分得開, the third; 看過再確認就成立: he connected "Bob", and somebody
    wrote entities without it. What he drew is kept, and leaves with it."""
    where = await marked_court(client, account_db, [MARKED], kind=OFFICIAL)
    [unit] = where.floor.slots
    review = answered(ENTITIES, {"spans": [ANN, BOB, ROME]}) | {"decision": "modify", "reason": "x"}
    await where.jia.sent(unit, {ENTITIES: review, RELATIONS: BYPASS})
    await leave_open(where, unit, 0, 1)
    leader = leader_of(where.floor)
    entities, item = await leader.ids()
    before = await leader.item(item)
    await (await another_leader(where)).resolve(entities, OWN, own={"spans": [ANN]})
    stored = (await kept(account_db)).written()

    refused = await leader.send(item, OWN, own=_to(BOB), revision=0)

    assert_status(refused, 409, MOVED)
    assert (await kept(account_db)).written() == stored
    now = await leader.item(item)
    assert before["connectableEntities"] == [ANN, BOB]
    assert (now["connectableEntities"], now["resolutionRevision"]) == ([ANN], 1)
    await leader.resolve(item, OWN, own=_to(BOB))
    made = await kept(account_db)
    [final] = made.finals
    assert made.resolutions[-1].custom_answer["value"] == _to(BOB)
    assert final.payload["outputs"][1]["value"] == {"triples": []}
    assert [each["relation"] for each in final.payload["left_out"]] == _to(BOB)["triples"]


@pytest.mark.parametrize("action", [A, B, OUT])
@pytest.mark.parametrize("kind", ["dry_run", OFFICIAL])
async def test_the_entities_he_was_given_have_changed(
    client: httpx.AsyncClient, account_db: AsyncSession, kind: Any, action: str
) -> None:
    """The same scenario, whatever he does with the relation: somebody settled an entity that no
    relation uses, so nothing would leave, but what he was given to connect is not the same. In a
    dry run he is given no entities, because he cannot answer himself; so there it is written."""
    where = await marked_court(client, account_db, [MARKED], kind=kind)
    [unit] = where.floor.slots
    review = answered(ENTITIES, {"spans": [ANN, BOB, ROME]}) | {"decision": "modify", "reason": "x"}
    await where.jia.sent(unit, {ENTITIES: review, RELATIONS: BYPASS})
    await leave_open(where, unit, 0, 1)
    leader = leader_of(where.floor)
    entities, item = await leader.ids()
    given = (await leader.item(item))["connectableEntities"]
    await (await another_leader(where)).resolve(entities, B)
    before = (await kept(account_db)).written()

    sent = await leader.send(item, action, revision=0)

    if kind != OFFICIAL:
        assert given is None
        assert ok_data(sent)["pendingCount"] == 0
        return
    assert given == [ANN, BOB]
    assert_status(sent, 409, MOVED)
    assert (await kept(account_db)).written() == before
    assert (await leader.item(item))["connectableEntities"] == [ANN, BOB, ROME]
    await leader.resolve(item, action)


async def test_entities_he_was_not_given_do_not_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Something of the relations was left out before he read it, so he could not answer himself and
    was given no entities; one that is settled since is none of his."""
    answer = [
        answered(ENTITIES, {"spans": [ANN, BOB]}),
        answered(RELATIONS, {"triples": [RELATION]}),
    ]
    where = await marked_court(client, account_db, [answer], kind=OFFICIAL)
    [unit] = where.floor.slots
    turned = RELATION | {"subject": RELATION["object"], "object": RELATION["subject"]}
    review = {
        ENTITIES: answered(ENTITIES, {"spans": [ANN, BOB, ROME]}),
        RELATIONS: answered(RELATIONS, {"triples": [turned]}),
    }
    how = {"decision": "modify", "reason": "x"}
    await where.jia.sent(unit, {kind: each | how for kind, each in review.items()})
    await leave_open(where, unit, 0, 1, 2)
    leader = leader_of(where.floor)
    entities, one, other = await leader.ids()
    await leader.resolve(one, OUT)
    assert (await leader.item(other))["connectableEntities"] is None
    await (await another_leader(where)).resolve(entities, B)

    assert ok_data(await leader.send(other, A, revision=1))["pendingCount"] == 0


async def test_a_relation_nobody_disputes_would_leave_now(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 兩種變動分得開, the fourth: he takes a side of another output type, and since he
    read it an entity is gone that a relation uses which nobody disputes."""
    kind = "single_label"
    answer = [answered(kind, label()["value"]), *MARKED]
    where = await marked_court(client, account_db, [answer])
    [unit] = where.floor.slots
    review = answered(ENTITIES, {"spans": [ANN]}) | {"decision": "modify", "reason": "x"}
    await where.jia.sent(unit, {kind: BYPASS, ENTITIES: review})
    await leave_open(where, unit, 0, 1)
    leader = leader_of(where.floor)
    mine, entities = await leader.ids()
    await (await another_leader(where)).resolve(entities, B)

    for action in (A, B, OUT):
        assert_status(await leader.send(mine, action, revision=0), 409, MOVED)
    await leader.resolve(mine, A)

    [final] = (await kept(account_db)).finals
    assert [each["relation"] for each in final.payload["left_out"]] == [RELATION]


async def test_a_number_nobody_can_have_read_is_a_change(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    where, leader = await _three(client, account_db)
    [item, *_] = await leader.ids()

    for revision in (1, 10**12):
        assert_status(await leader.send(item, A, revision=revision), 409, RESOLVED)
    assert (await kept(account_db)).resolutions == []
    assert (await leader.ask(ITEM, item=item)).status_code == 200


async def test_whoever_comes_second_is_told_the_reason_and_not_that_the_round_is_over(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """The first one ended the round; the second gets his own reason (final-exceptions D4)."""
    where = await court(audit_client, audit_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: BYPASS})
    await leave_open(where, unit, 0)
    leader = leader_of(where.floor)
    [item] = await leader.ids()
    another = await another_leader(where)

    await another.resolve(item, B)
    late = await leader.send(item, A, revision=0)

    body = assert_status(late, 409, RESOLVED)
    assert body["data"] is None
    assert "waiting" not in json.dumps(body)
