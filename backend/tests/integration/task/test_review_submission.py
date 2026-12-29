"""Sending a review (spec review-submission "沒做完的送不出去而且一次說完", "一次送出全部成立或什麼
都不留", "看的不是最新的答案就不寫入"; annotation-review-submission system-design §送出時).

Who may send one is in ``test_review_submission_access.py``, sending it again in
``test_review_submission_replay.py`` and what two connections do at once in
``test_review_submission_race.py``. What becomes of a review is told case by case in
``tests/unit/task/test_review_outcome.py``.
"""

import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_revision import review_revision
from tests.support.annotation_writes import label, output
from tests.support.failing_writes import failing_commit, writes_of
from tests.support.review_sending import MANY, ONE, TEXT, THREE, TWO, Sender, desk, kept
from tests.support.review_workspace import decision
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

NOTHING_LEFT = {"count": 0, "hasBlocked": False, "next": None}


def _stored(answer: dict[str, Any]) -> dict[str, Any]:
    """Return an answer as it is stored."""
    return {
        "kind": answer["outputType"],
        "value": answer["value"],
        "bypassed": answer["bypassed"],
        "bypass_reason": answer["bypassReason"],
    }


def _entry(
    answer: dict[str, Any], chosen: str, reason: str = "", *, changed: bool = False
) -> dict[str, Any]:
    return {
        "output_key": answer["outputType"],
        "decision": chosen,
        "reason": reason,
        "answer_changed": changed,
        "answer": _stored(answer),
    }


async def _save_a_draft(jia: Sender, unit: uuid.UUID) -> None:
    marks = (await jia.who.unit(unit))["answer"]["outputs"]
    chosen = decision(ONE, "bypass", reason="a draft", mark=marks[0]["answerMark"])
    assert (await jia.who.save(unit, chosen, revision="none")).status_code == 200


# --- what is stored ---------------------------------------------------------------------


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
async def test_a_review_without_a_change_settles_the_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, kind: str
) -> None:
    """Both stages alike; the unit is settled at the moment it was reviewed."""
    floor, jia = await desk(client, account_db, kind=kind, slots=2)
    unit, other = floor.slots

    data = await jia.sent(unit)

    item = await floor.item_of(other)
    following = {
        "unitId": str(other),
        "datasetItemId": str(item),
        "annotatorId": str(floor.annotators[0].member),
    }
    assert data == {
        "state": "finalized",
        "actionable": {"count": 1, "hasBlocked": False, "next": following},
    }
    now = await kept(account_db)
    [review] = now.revisions
    [stored] = [each for each in now.units if each.assignment_id == unit]
    assert (review.assignment_id, review.version, review.answer_version) == (unit, 1, 1)
    assert review.decision_payload == {"outputs": [_entry(label(), "accept")]}
    assert review.dispute_count == 0
    assert (stored.review_version, stored.reviewer_membership_id) == (1, jia.who.member)
    assert stored.reviewed_at == stored.settled_at == review.submitted_at


async def test_a_change_leaves_a_dispute_with_everything_that_was_decided(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The whole content: every decision, reason and answer, and the number of disputed items."""
    floor, jia = await desk(client, account_db, outputs=THREE)
    [unit] = floor.slots
    other = output(TWO, {"paths": [["emotion"]]})

    data = await jia.sent(
        unit,
        {
            TWO: {**other, "decision": "modify", "reason": "語氣是反諷"},
            TEXT: {"decision": "bypass", "reason": "不清楚"},
        },
    )

    now = await kept(account_db)
    [review], [stored] = now.revisions, now.units
    assert data == {"state": "disputed", "actionable": NOTHING_LEFT}
    assert review.decision_payload == {
        "outputs": [
            _entry(label(), "accept"),
            _entry(other, "modify", "語氣是反諷", changed=True),
            _entry(output(TEXT, {"text": "made up"}), "bypass", "不清楚"),
        ]
    }
    assert review.dispute_count == 2
    assert (stored.review_version, stored.settled_at) == (1, None)
    assert stored.reviewed_at == review.submitted_at


async def test_nothing_may_be_missing(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """[04-02-S177] 缺理由不擋送出: the reason is an empty text, and the key is there."""
    floor, jia = await desk(client, account_db)

    data = await jia.sent(floor.slots[0], {ONE: {**label("negative"), "decision": "modify"}})

    [review] = (await kept(account_db)).revisions
    assert data["state"] == "disputed"
    assert review.decision_payload["outputs"][0]["reason"] == ""


async def test_a_reason_is_optional_and_an_accepted_answer_has_none(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S212] 理由是選填; one from before the answer was accepted is not kept."""
    floor, jia = await desk(client, account_db, slots=2)
    first, second = floor.slots

    await jia.sent(first, {ONE: {**label("negative"), "decision": "modify", "reason": ""}})
    await jia.sent(second, {ONE: {"decision": "accept", "reason": "CANARY-old"}})

    reviews = {each.assignment_id: each for each in (await kept(account_db)).revisions}
    assert {
        unit: each.decision_payload["outputs"][0]["reason"] for unit, each in reviews.items()
    } == {first: "", second: ""}


async def test_all_three_versions_stay_there(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S216] 保留三份供追溯: what was submitted and what each review made of it.

    The tab that shows them is #1351's.
    """
    floor, jia = await desk(client, account_db)
    [unit] = floor.slots
    await jia.sent(unit, {ONE: {**label("negative"), "decision": "modify", "reason": "first"}})
    before = await kept(account_db)
    first = before.revisions[0].decision_payload

    await jia.sent(unit, {ONE: {**label("neutral"), "decision": "modify", "reason": "second"}})

    now = await kept(account_db)
    assert [each.version for each in now.revisions] == [1, 2]
    assert now.revisions[0].decision_payload == first
    assert first == {"outputs": [_entry(label("negative"), "modify", "first", changed=True)]}
    assert now.revisions[1].decision_payload == {
        "outputs": [_entry(label("neutral"), "modify", "second", changed=True)]
    }
    assert now.records == before.records
    [record] = now.records
    assert {"outputs": [_stored(label())]} in record


async def test_the_draft_is_gone_with_the_review(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S221] 送出後草稿清除, only his on this unit."""
    floor, jia = await desk(client, account_db, slots=2)
    unit, other = floor.slots
    for each in floor.slots:
        await _save_a_draft(jia, each)

    await jia.sent(unit, {ONE: {"decision": "bypass", "reason": "sent"}})

    now = await kept(account_db)
    ended = {each.assignment_id: each.invalidated_at for each in now.drafts}
    assert ended == {unit: now.revisions[0].submitted_at, other: None}
    assert (await jia.who.unit(unit))["draft"] is None
    assert len((await jia.who.unit(other))["draft"]["decisions"]) == 1


async def test_what_cannot_be_decided_needs_no_answer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 無法裁決不檢查答案; the annotator's is stored."""
    floor, jia = await desk(client, account_db, outputs=(ONE, TWO))

    data = await jia.sent(
        floor.slots[0], {ONE: {**output(ONE, {"paths": []}), "decision": "bypass"}}
    )

    [review] = (await kept(account_db)).revisions
    assert data["state"] == "disputed"
    assert review.decision_payload["outputs"] == [
        _entry(label(), "bypass"),
        _entry(MANY, "accept"),
    ]
    assert review.dispute_count == 1


async def test_every_kind_of_event(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """Scenario: 每一種歷程."""
    floor, jia = await desk(client, account_db, outputs=THREE)
    [unit] = floor.slots
    other = output(TWO, {"paths": [["emotion"]]})
    submitted = (await kept(account_db)).events

    await jia.sent(
        unit,
        {
            TWO: {**other, "decision": "modify", "reason": "too many"},
            TEXT: {"decision": "bypass", "reason": "unclear"},
        },
    )

    now = await kept(account_db)
    events, [review] = now.events[len(submitted) :], now.revisions
    assert [(each.action, each.output_key, each.reason) for each in events] == [
        ("accepted", ONE, ""),
        ("modified", TWO, "too many"),
        ("bypassed", TEXT, "unclear"),
    ]
    assert {
        (each.assignment_id, each.actor_membership_id, each.actor_task_role) for each in events
    } == {(unit, jia.who.member, "reviewer")}
    assert {each.review_revision_id for each in events} == {review.id}
    assert {each.occurred_at for each in events} == {review.submitted_at}
    assert all(each.account_session_id is not None for each in events)
    assert [each.lead_time_ms for each in events] == [42_000, None, None]
    assert [each.started_at is not None for each in events] == [True, False, False]
    texts = _stored(output(TEXT, {"text": "made up"}))
    assert [each.result_snapshot for each in events] == [
        None,
        {"outputs": [_stored(label()), _stored(other), texts]},
        None,
    ]


async def test_neither_the_annotation_nor_the_status_of_a_member_is_touched(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 標記員的作答與成員資格不動; the reviewer's last activity alone moves."""
    floor, jia = await desk(client, account_db, slots=2)
    before = await kept(account_db)

    await jia.sent(floor.slots[0], {ONE: {"decision": "bypass"}})

    now = await kept(account_db)
    assert now.records == before.records
    assert now.members == before.members
    assert now.tasks == before.tasks
    moved = {member for member, at in now.active.items() if at != before.active[member]}
    assert moved == {jia.who.member}
    assert now.active[jia.who.member] == now.revisions[0].submitted_at


# --- what is refused --------------------------------------------------------------------


async def test_everything_that_is_missing_is_said_at_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種擋下的原因, by the places of the request."""
    floor, jia = await desk(client, account_db, outputs=THREE)
    [unit] = floor.slots
    await _save_a_draft(jia, unit)
    before = await kept(account_db)

    response = await jia.send(
        unit,
        {
            ONE: {"decision": None},
            TWO: {**output(TWO, {"paths": []}), "decision": "accept"},
            TEXT: {"decision": "modify", "reason": "CANARY-reason"},
        },
    )

    body = assert_status(response, 400, "REVIEW_INVALID")
    assert [(each["location"], each["field"], each["code"]) for each in body["errors"]] == [
        ("body", "outputs.0", "decision_required"),
        ("body", "outputs.1", "answer_required"),
        ("body", "outputs.2", "answer_unchanged"),
    ]
    assert all(each["message"] for each in body["errors"])
    for word in ("CANARY", "positive", "made up"):
        assert word not in response.text
    assert (await kept(account_db)).written() == before.written()


async def test_a_changed_answer_has_to_fit_the_settings(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    floor, jia = await desk(client, account_db)
    before = await kept(account_db)

    response = await jia.send(
        floor.slots[0], {ONE: {**label("CANARY-other"), "decision": "accept"}}
    )

    body = assert_status(response, 400, "REVIEW_INVALID")
    assert [(each["field"], each["code"]) for each in body["errors"]] == [
        ("outputs.0.value.paths.0", "unknown_option")
    ]
    assert "CANARY" not in response.text
    assert (await kept(account_db)).written() == before.written()


async def test_every_output_type_has_to_be_there_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 輸出類型對不上."""
    floor, jia = await desk(client, account_db, outputs=(ONE, TWO))
    [unit] = floor.slots
    body = await jia.body(unit)
    one, two = body["outputs"]
    before = await kept(account_db)

    told = {}
    for name, outputs in {
        "missing": [one],
        "twice": [one, two, one],
        "unknown": [one, two, two | {"outputType": "CANARY"}],
        "too long": [one, two | {"reason": "長" * 501}],
    }.items():
        response = await jia.send_body(unit, body | {"outputs": outputs})
        assert "CANARY" not in response.text
        refused = assert_status(response, 422, "VALIDATION_FAILED")
        told[name] = [(each["field"], each["code"]) for each in refused["errors"]]

    assert told["missing"] == [("outputs", "required")]
    assert told["twice"] == [("outputs.2.outputType", "duplicate")]
    assert told["unknown"] == [("outputs.2.outputType", "unknown_option")]
    assert [field for field, _ in told["too long"]] == ["outputs.1.reason"]
    assert (await kept(account_db)).written() == before.written()


async def test_an_answer_that_was_changed_since_is_not_reviewed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 標記員先改過, one after the other; the race is in ``..._race.py``."""
    floor, jia = await desk(client, account_db)
    [unit] = floor.slots
    seen = await jia.body(unit)
    assert (await floor.write(unit, label("negative"))).status_code == 200
    before = await kept(account_db)

    # What is wrong inside is not told of an answer he has not seen.
    for body in (seen, seen | {"outputs": [seen["outputs"][0] | {"decision": None}]}):
        response = await jia.send_body(unit, body)
        assert_status(response, 409, "REVIEW_ANSWER_CHANGED")
        assert "negative" not in response.text

    assert (await kept(account_db)).written() == before.written()
    assert (await jia.sent(unit))["state"] == "finalized"
    assert (await kept(account_db)).revisions[0].answer_version == 2


async def test_the_mark_of_another_unit_is_none_of_this_one(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    floor, jia = await desk(client, account_db, slots=2)
    mine, other = floor.slots
    revision = review_revision(mine, uuid.uuid4(), 1)

    for wrong in (revision, "", (await jia.body(other))["answerRevision"]):
        body = await jia.body(mine) | {"answerRevision": wrong}
        assert_status(await jia.send_body(mine, body), 409, "REVIEW_ANSWER_CHANGED")


# --- when something fails ---------------------------------------------------------------


async def test_a_failure_on_the_way_leaves_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 途中失敗時什麼都不留: every write in turn, then the commit."""
    floor, jia = await desk(client, account_db, slots=2)
    counted, unit = floor.slots
    engine = app.state.engine.sync_engine
    for each in floor.slots:
        await _save_a_draft(jia, each)
    chosen = {ONE: {**label("negative"), "decision": "modify", "reason": "CANARY-reason"}}
    with writes_of(engine) as writes:
        await jia.sent(counted, chosen)
    before = await kept(account_db)

    async def fails() -> None:
        response = await jia.send(unit, chosen)
        assert_status(response, 500, "INTERNAL_ERROR")
        assert "CANARY" not in response.text
        assert (await kept(account_db)).written() == before.written()

    assert writes == [
        "task",
        "task_membership",
        "annotation_review_unit",
        "annotation_review_submission_revision",
        "annotation_review_unit",
        "annotation_review_draft",
        "annotation_history_event",
    ]
    for place in range(1, len(writes) + 1):
        with writes_of(engine, fail_at=place):
            await fails()
    with failing_commit(engine):
        await fails()

    assert (await jia.sent(unit, chosen))["state"] == "disputed"
