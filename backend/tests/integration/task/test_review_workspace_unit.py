"""One review unit in full (api-contract §getReviewWorkspaceUnit).

Covers "每一種情況只給列出的內容" and "一個回應讀自同一個時間點且不留紀錄" of the spec
review-workspace-access. The answers were submitted through the real route. Which entities a
correction can choose from is in ``test_review_entities_sources.py``, and saving decisions in
``test_review_drafts.py``.
"""

import json
import re
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_revision import encode
from app.modules.task.decision_payload import DraftDecision, build
from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    AnnotationReviewUnit,
    Task,
    TaskAnnotationAssignment,
    TaskConfigVersion,
)
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from tests.factories.datasets import source_file
from tests.support.annotation_list import exclude_slot, set_config
from tests.support.annotation_writes import label, output, write_body, write_path
from tests.support.dialogue import THREAD, mark
from tests.support.history import Person, add_person, membership_status
from tests.support.leak_scan import sent_statements
from tests.support.pause import read_during
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import REVIEWED_AT, decided, give_unit, review_unit
from tests.support.review_workspace import NOBODYS_UNIT, UNIT, UNITS, Reviewer, as_reviewer
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

HASH = re.compile("[0-9a-f]{64}")
BYPASSED = output("multi_label", bypassed=True, reason="看不懂")
CONTENT = {
    *("unitId", "datasetItemId", "state", "branch", "fields", "answer", "entities", "draft"),
    *("reviewRevision", "review", "route", "ruledAs", "finalCard"),
    *("arbitration", "ruling"),
}


async def _floor(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Floor, Reviewer]:
    """Return a dry run and its first reviewer; the slots are still to be submitted."""
    how = {"reviewers": 1, "slots": 1, "kind": "dry_run"} | how
    floor = await add_floor(client, db, **how)
    return floor, await as_reviewer(client, floor, floor.reviewers[0])


async def _draft(
    db: AsyncSession, floor: Floor, slot: uuid.UUID, *decisions: DraftDecision
) -> None:
    """Store decisions of the first reviewer on the unit, as saving will."""
    db.add(
        AnnotationReviewDraft(
            task_id=floor.ready.id,
            run_id=floor.work.run_id,
            assignment_id=slot,
            reviewer_membership_id=floor.reviewers[0],
            decision_payload=build(decisions),
            version=3,
            updated_at=REVIEWED_AT,
        )
    )
    await db.commit()


def _decision(answer: dict[str, Any], number: int, chosen: Any, reason: str = "") -> DraftDecision:
    told = answer["outputs"][number]
    return DraftDecision(
        told["outputType"],
        chosen,
        reason,
        edited=chosen == "modify",
        answer_mark=told["answerMark"],
    )


async def test_a_unit_he_can_review_comes_whole(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    floor, jia = await _floor(client, account_db, outputs=("single_label", "multi_label"))
    [slot] = floor.slots
    await floor.write(slot, label(), BYPASSED)

    told = await jia.unit(slot)

    assert set(told) == CONTENT
    assert (told["unitId"], told["branch"], told["state"]) == (str(slot), "reviewable", "pending")
    assert told["datasetItemId"] == str(await floor.item_of(slot))
    assert [(each["name"], each["role"], each["format"]) for each in told["fields"]] == [
        ("text", "input", "text")
    ]
    outputs = told["answer"]["outputs"]
    marks = [each.pop("answerMark") for each in outputs]
    assert outputs == [label(), BYPASSED]
    assert all(HASH.fullmatch(each) for each in (*marks, told["answer"]["revision"]))
    assert told["entities"] == []
    assert told["draft"] == {"revision": "none", "decisions": [], "outdatedCount": 0}


async def test_what_each_branch_gets(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """Scenario: 每一種畫面拿得到的: the question and the answer always, the rest only to review."""
    db = account_db
    floor, jia = await _floor(client, db, reviewers=2, arbiters=1)
    [slot] = floor.slots
    await floor.write(slot, label())
    yi, arbiter = floor.reviewers[1:]
    outside = await add_person(db, floor.ready.id, "reviewer")
    await give_unit(db, slot, jia.member)
    reviewable = await jia.unit(slot)
    answer = reviewable["answer"]
    await _draft(db, floor, slot, _decision(answer, 0, "accept"))
    people = {
        "not_assigned": await as_reviewer(client, floor, yi),
        "arbitration": await as_reviewer(client, floor, arbiter),
        "off_roster": await as_reviewer(client, floor, outside.membership_id),
    }
    told = {name: await people[name].unit(slot) for name in ("not_assigned", "off_roster")}
    await review_unit(db, slot, jia.member, decided=decided(answer))
    people["own_dispute"] = jia
    told |= {name: await people[name].unit(slot) for name in ("arbitration", "own_dispute")}
    told |= {"finalized": await _settled(db, jia, slot)}

    assert reviewable["draft"] is not None
    _of_the_review(reviewable, told)
    assert reviewable["answer"]["outputs"][0]["answerMark"]
    for branch, seen in told.items():
        assert seen["branch"] == branch
        assert set(seen) == CONTENT
        assert seen["fields"] == reviewable["fields"]
        assert (seen["draft"], seen["entities"]) == (None, [])
        [given] = seen["answer"]["outputs"]
        assert given == label() | {"answerMark": None}
        assert seen["answer"]["revision"] == answer["revision"]
        assert not [each for each in (jia.member, jia.user_id) if str(each) in str(seen)]
    assert [told[name]["state"] for name in ("not_assigned", "own_dispute", "finalized")] == [
        "pending",
        "disputed",
        "finalized",
    ]


def _of_the_review(reviewable: dict[str, Any], told: dict[str, dict[str, Any]]) -> None:
    """Assert which branches have the four fields of a review that was sent."""
    assert reviewable["reviewRevision"] == "0"
    assert [reviewable[name] for name in ("review", "route", "finalCard")] == [None] * 3

    def having(name: str) -> set[str]:
        return {branch for branch, seen in told.items() if seen[name] is not None}

    assert having("review") == {"own_dispute"}
    assert having("reviewRevision") == {"own_dispute", "arbitration"}
    assert having("finalCard") == having("route") == {"finalized"}
    # The two sides are only there for who can rule, and nobody has ruled yet.
    assert having("arbitration") == {"arbitration"}
    assert (having("ruling"), reviewable["ruling"], reviewable["arbitration"]) == (
        set(),
        None,
        None,
    )
    assert told["own_dispute"]["reviewRevision"] == "1"


async def _settled(db: AsyncSession, jia: Reviewer, slot: uuid.UUID) -> dict[str, Any]:
    await db.execute(AnnotationReviewDraft.__table__.delete())
    await db.execute(
        update(AnnotationReviewUnit)
        .where(AnnotationReviewUnit.assignment_id == slot)
        .values(settled_at=REVIEWED_AT)
    )
    await db.commit()
    return await jia.unit(slot)


async def test_the_marks_do_not_tell_how_often_somebody_changed_his_answer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 記號看不出改過幾次."""
    floor, jia = await _floor(client, account_db, slots=2)
    often, once = floor.slots
    for name in ("negative", "neutral", "negative"):
        assert (await floor.write(often, label(name), action="draft")).status_code == 200
    for name in ("neutral", "positive"):
        assert (await floor.write(often, label(name))).status_code == 200
    await floor.write(once, label("positive"))

    first, second = [await jia.unit(slot) for slot in (often, once)]
    await floor.write(once, label("negative"))
    changed = await jia.unit(once)

    assert first["answer"]["outputs"] == second["answer"]["outputs"]
    revisions = [each["answer"]["revision"] for each in (first, second, changed)]
    assert len(set(revisions)) == 3
    assert all(HASH.fullmatch(each) for each in revisions)
    marks = [each["answer"]["outputs"][0]["answerMark"] for each in (second, changed)]
    assert marks[0] != marks[1]
    assert set(first["answer"]) == {"revision", "outputs"}
    assert not re.search(r'version|[tT]ime|[a-z]At"|submitted|saved', json.dumps(first))


async def test_a_decision_on_an_answer_that_changed_is_counted_and_not_given(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只有改過的那一種要重新做, the reading: only a number says it."""
    db = account_db
    floor, jia = await _floor(client, db, outputs=("single_label", "multi_label"))
    [slot] = floor.slots
    many = output("multi_label", {"paths": [["emotion"], ["surprise"]]})
    await floor.write(slot, label("positive"), many)
    answer = (await jia.unit(slot))["answer"]
    decided = [_decision(answer, 0, "bypass", "CANARY-old"), _decision(answer, 1, "modify", "太長")]
    await _draft(db, floor, slot, *decided)

    whole = (await jia.unit(slot))["draft"]
    turned = output("multi_label", {"paths": [["surprise"], ["emotion"]]})
    await floor.write(slot, label("neutral"), turned)
    response = await jia.ask(UNIT, unit=slot)

    assert [each["outputType"] for each in whole["decisions"]] == ["single_label", "multi_label"]
    draft = response.json()["data"]["draft"]
    assert draft["decisions"] == [
        {"outputType": "multi_label", "decision": "modify", "reason": "太長", "edited": True}
    ]
    assert (draft["outdatedCount"], whole["outdatedCount"]) == (1, 0)
    assert draft["revision"] == whole["revision"] != "none"
    assert "CANARY" not in response.text


async def test_the_only_reviewer_reviews_what_he_annotated_himself(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 自己標的那一筆歸自己審."""
    floor, jia = await _floor(client, account_db, pending=[None], slots=0)
    slot = await jia.owes(floor.prepared[0])
    assert_status(await jia.ask(UNIT, unit=slot), 409, "REVIEW_OWN_ITEM_PENDING")
    item = await floor.item_of(slot)
    body = write_body((label("neutral"),), encode(slot, None, 0))
    sent = await jia.browser.request(
        "PUT",
        write_path(floor.ready.id, item, "submission"),
        csrf=True,
        params={"runType": "dry_run"},
        json=body,
    )
    assert sent.status_code == 200, sent.text

    told = await jia.unit(slot)

    assert told["branch"] == "reviewable"
    assert told["answer"]["outputs"][0]["value"] == {"paths": [["neutral"]]}


async def test_a_dialogue_comes_turn_by_turn(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 對話串一則一則給, with the marks as they were sent."""
    db = account_db
    talk = [{"text": "今天很熱", "who": "甲"}, {"text": "對"}, {"text": "😀去台北", "who": "乙"}]
    records = [{"talk": talk}, {"talk": talk}]
    kinds = ("entity_recognition",)
    file = source_file(records, public=["talk"])
    floor = await add_floor(
        client, db, reviewers=1, slots=0, kind="dry_run", files=[file], outputs=kinds
    )
    await set_config(
        db, floor.ready.id, field_role_map={"talk": "input"}, thread_field_map=dict(THREAD)
    )
    who = floor.annotators[0]
    run = await add_trial_round(db, floor.ready.id, holders=[who.member])
    [slot] = run.slots
    floor.holders[slot] = who
    entity = await _type_of_entity(db, floor)
    spans = [
        mark("今天", 0, 1, label=entity),
        mark("台北", 2, 3, label=entity),
        {"text": "明天", "label": entity},
    ]
    sent = await floor.write(slot, output("entity_recognition", {"spans": spans}))
    assert sent.status_code == 200, sent.text
    jia = await as_reviewer(client, floor, floor.reviewers[0])
    question = await who.browser.request(
        "GET",
        write_path(floor.ready.id, await floor.item_of(slot), "draft").rsplit("/", 1)[0],
        params={"runType": "dry_run"},
    )

    told = await jia.unit(slot)

    assert told["fields"] == question.json()["data"]["fields"]
    assert [turn["text"] for turn in told["fields"][0]["turns"]] == [each["text"] for each in talk]
    assert told["answer"]["outputs"][0]["value"] == {"spans": spans}
    assert told["entities"] == []


async def _type_of_entity(db: AsyncSession, floor: Floor) -> str:
    task = await db.get_one(Task, floor.ready.id, populate_existing=True)
    version = await db.get_one(TaskConfigVersion, task.current_config_version_id)
    name: str = version.config_payload["output_configs"]["entity_recognition"]["entities"][0][
        "name"
    ]
    return name


# --- 不給的 -----------------------------------------------------------------------------


async def test_what_is_no_unit_of_the_run_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """標記員只存過草稿、被排除、別的回合、不存在、格式不對 answer alike."""
    db = account_db
    floor, jia = await _floor(client, db, pending=[0], slots=3)
    drafted, untouched, gone = floor.slots
    await floor.write(drafted, label("negative"), action="draft")
    await floor.write(gone, label())
    await exclude_slot(db, gone)

    told = []
    for unit in (drafted, untouched, gone, NOBODYS_UNIT, "CANARY", floor.ready.id):
        body = assert_status(await jia.ask(UNIT, unit=unit), 404, "NOT_FOUND")
        del body["traceId"], body["timestamp"]
        told.append(body)
    official = await jia.ask(UNIT, unit=floor.prepared[0], runType="official_run")

    assert_status(official, 404, "NOT_FOUND")
    assert all(each == told[0] for each in told)
    assert "negative" not in caplog.text


async def test_an_item_he_still_has_to_annotate_is_refused_before_the_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The draft stays, and after his own submission it is there again (送出之後照常)."""
    db = account_db
    floor, jia = await _floor(client, db)
    [slot] = floor.slots
    await floor.write(slot, label())
    answer = (await jia.unit(slot))["answer"]
    await _draft(db, floor, slot, _decision(answer, 0, "accept"))
    before = await jia.unit(slot)
    own = await jia.owes(slot, "saved")

    with sent_statements(app.state.engine.sync_engine) as sent:
        refused = await jia.ask(UNIT, unit=slot)
    assert_status(refused, 409, "REVIEW_OWN_ITEM_PENDING")
    asked = " ".join(sent)
    assert "annotation_review_unit" not in asked
    assert "annotation_review_draft" not in asked
    assert "public_payload" not in asked

    record = await db.scalar(select(AnnotationRecord).where(AnnotationRecord.assignment_id == own))
    assert record is not None
    record.status, record.submitted_at = "submitted", record.saved_at
    await db.commit()
    assert await jia.unit(slot) == before
    assert before["draft"]["decisions"] != []


# --- 同一個時間點 -----------------------------------------------------------------------


async def _to_another(floor: Floor, jia: Reviewer, slot: uuid.UUID) -> None:
    del jia
    await give_unit(floor.db, slot, floor.reviewers[1])


async def _once_more(floor: Floor, jia: Reviewer, slot: uuid.UUID) -> None:
    del jia
    assert (await floor.write(slot, label("negative"))).status_code == 200


async def _removed(floor: Floor, jia: Reviewer, slot: uuid.UUID) -> None:
    del slot
    person = Person(jia.user_id, "", jia.member, "reviewer")
    await membership_status(floor.db, person, "removed")


CHANGES: dict[str, Callable[[Floor, Reviewer, uuid.UUID], Awaitable[None]]] = {
    "reassigned": _to_another,
    "submitted again": _once_more,
    "removed": _removed,
}


@pytest.mark.parametrize("change", CHANGES)
@pytest.mark.parametrize(
    ("operation", "before"),
    [
        pytest.param(UNIT, "task_reviewer_roster_member", id="the unit before the viewer"),
        pytest.param(UNIT, "answer_payload", id="the unit before the answer"),
        pytest.param(UNIT, "public_payload", id="the unit before the question"),
        pytest.param(UNITS, "count(", id="the column before the counts"),
        pytest.param(UNITS, "public_payload", id="the column before the texts"),
    ],
)
async def test_a_change_during_the_reading_is_not_half_seen(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    operation: str,
    before: str,
    change: str,
) -> None:
    """Scenario: 讀到一半有人動作: the answer is the whole of what it was before."""
    floor, jia = await _floor(client, account_db, reviewers=2)
    [slot] = floor.slots
    await floor.write(slot, label())
    await give_unit(account_db, slot, jia.member)
    whole = (await jia.ask(operation, unit=slot)).json()["data"]

    response = await read_during(
        app.state.engine.sync_engine,
        before,
        jia.ask(operation, unit=slot),
        lambda: CHANGES[change](floor, jia, slot),
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"] == whole
    after = await jia.ask(operation, unit=slot)
    unseen = change == "submitted again" and operation == UNITS
    assert unseen or after.status_code == 404 or after.json()["data"] != whole


async def test_reading_writes_nothing_and_always_asks_as_often(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    db = account_db
    floor, jia = await _floor(client, db, slots=2, pending=[0] * 6)
    for slot in floor.slots:
        await floor.write(slot, label())

    async def kept() -> list[int | None]:
        await db.rollback()
        models = (AnnotationReviewDraft, AnnotationHistoryEvent, TaskAnnotationAssignment)
        return [await db.scalar(select(func.count()).select_from(each)) for each in models]

    counted, before = [], await kept()
    for slot in floor.slots:
        with sent_statements(app.state.engine.sync_engine) as sent:
            await jia.unit(slot)
        counted.append(sent)

    assert counted[0] == counted[1]
    assert await kept() == before
