"""Integration tests of ``record_history`` on both databases (annotation-history D1, D5–D7).

Covers the spec ``annotation-history`` requirements
"事件與產生它的動作一起成立或一起退回", "快照只能是作答",
"每一次動作都記起算時間且耗時只在第一筆" and "事件記下真正動手的人" as
far as they are about writing. What is refused before the database is asked is in
``tests/unit/task/test_history_write_checks.py``, two writers at once in
``test_history_writer_race.py``.
"""

import json
import logging
import uuid
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import AccountSession
from app.modules.task.history_types import (
    HistoryEntryError,
    HistoryItem,
    HistoryWrite,
    WorkTiming,
)
from app.modules.task.models import AnnotationHistoryEvent, TaskAnnotationAssignment
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.service import record_history
from tests.support.annotation_list import set_config
from tests.support.history import (
    AT,
    HistoryScene,
    Person,
    add_event,
    add_history_task,
    add_person,
    add_scene,
    answer,
    marker,
    minutes,
)
from tests.support.leak_scan import sent_statements

pytestmark = pytest.mark.integration

_CASES = json.loads(
    (Path(__file__).parents[2] / "contracts" / "answer_value_cases.json").read_text("utf-8")
)
COMPLETE_ANSWERS = [
    case
    for case in _CASES["payloads"]
    if case["name"].endswith(": a complete answer")
    or case["name"] in {"a dimension called split", "labels called gold and expected"}
]


@pytest.fixture
async def scene(account_db: AsyncSession) -> HistoryScene:
    """One item with two slots, and nobody has done anything yet."""
    return await add_scene(account_db)


def _item(slot: uuid.UUID, action: str, **values: Any) -> HistoryItem:
    fields: dict[str, Any] = {
        "assignment_id": slot,
        "action": action,
        "output_key": None if action in {"draft_saved", "submitted"} else "entity_recognition",
        "reason": "",
        # A ruling only has a snapshot when it changed the answer.
        "answer_changed": action in ("adjudicated", "exception_resolved"),
        "snapshot": None if action in {"draft_saved", "excluded"} else answer("positive"),
        "source_id": None,
    }
    return HistoryItem(**(fields | values))


def _write(scene: HistoryScene, actor: Person, *items: HistoryItem, **values: Any) -> HistoryWrite:
    write = HistoryWrite(
        task_id=scene.task_id,
        actor_membership_id=actor.membership_id,
        actor_task_role=actor.role,
        account_session_id=None,
        at=AT,
        timing=WorkTiming.measured(AT, 60_000),
        items=items,
    )
    return replace(write, **values)


async def _stored(db: AsyncSession, *slots: uuid.UUID) -> list[AnnotationHistoryEvent]:
    """Return the committed events of the slots, by slot in the order given, then by number."""
    await db.rollback()
    event = AnnotationHistoryEvent
    rows = await db.scalars(
        select(event).where(event.assignment_id.in_(slots)).order_by(event.event_no)
    )
    return sorted(rows, key=lambda row: slots.index(row.assignment_id))


async def _refusal(db: AsyncSession, write: HistoryWrite) -> str:
    """Return why the write was refused, after checking that it left nothing behind."""
    before = [event.id for event in await _stored(db, *(i.assignment_id for i in write.items))]
    with pytest.raises(HistoryEntryError) as raised:
        await record_history(db, write)
    await db.commit()
    after = [event.id for event in await _stored(db, *(i.assignment_id for i in write.items))]
    assert after == before
    return raised.value.reason


async def test_the_events_of_an_action_are_there_together_or_not_at_all(
    account_db: AsyncSession, scene: HistoryScene
) -> None:
    """一次送出的多筆事件一起成立或一起退回."""
    first, second = scene.slots
    await add_event(account_db, first, scene.annotators[0], "submitted", "earlier")
    items = (_item(second, "modified"), _item(first, "modified"), _item(first, "accepted"))

    ids = await record_history(account_db, _write(scene, scene.reviewer, *items))
    await account_db.commit()
    await record_history(account_db, _write(scene, scene.reviewer, *items))
    await account_db.rollback()

    events = await _stored(account_db, first, second)
    assert [(e.assignment_id, e.event_no, e.action) for e in events] == [
        (first, 1, "submitted"),
        (first, 2, "modified"),
        (first, 3, "accepted"),
        (second, 1, "modified"),
    ]
    assert ids == (events[3].id, events[1].id, events[2].id)


async def test_submitting_again_is_a_second_event(
    account_db: AsyncSession, scene: HistoryScene
) -> None:
    """改過再送是第二筆已送出."""
    slot, author = scene.slots[0], scene.annotators[0]
    for text, at in (("first", AT), ("second", minutes(5))):
        item = _item(slot, "submitted", snapshot=answer(text), answer_changed=True)
        await record_history(account_db, _write(scene, author, item, at=at))
        await account_db.commit()

    events = await _stored(account_db, slot)

    assert [(e.event_no, e.occurred_at) for e in events] == [(1, AT), (2, minutes(5))]
    assert [e.result_snapshot for e in events] == [answer("first"), answer("second")]


async def test_a_slot_of_another_task_refuses_the_whole_action(
    account_db: AsyncSession, scene: HistoryScene
) -> None:
    """單位不屬於這個任務時拒絕."""
    other = await add_scene(account_db)
    items = (_item(scene.slots[0], "accepted"), _item(other.slots[0], "accepted"))

    assert await _refusal(account_db, _write(scene, scene.reviewer, *items)) == "unknown_unit"
    missing = _item(uuid.uuid4(), "accepted")
    assert await _refusal(account_db, _write(scene, scene.reviewer, missing)) == "unknown_unit"


async def test_a_membership_of_another_role_or_task_is_refused(
    account_db: AsyncSession, scene: HistoryScene
) -> None:
    """成員身分和角色不符時拒絕."""
    annotator = scene.annotators[0]
    await add_person(
        account_db, scene.task_id, "project_leader", annotator.name, user_id=annotator.user_id
    )
    stranger = await add_person(account_db, await add_history_task(account_db), "reviewer")
    slot = scene.slots[0]
    as_reviewer = _write(scene, replace(annotator, role="reviewer"), _item(slot, "accepted"))
    as_leader = _write(scene, replace(annotator, role="project_leader"), _item(slot, "excluded"))
    from_elsewhere = _write(scene, stranger, _item(slot, "accepted"))

    for write in (as_reviewer, as_leader, from_elsewhere):
        assert await _refusal(account_db, write) == "actor_role"


async def test_the_actor_his_role_and_his_session_are_kept(
    account_db: AsyncSession, scene: HistoryScene
) -> None:
    """不確定的登入紀錄留空: an open session is not used to guess."""
    actor = scene.reviewer
    session = AccountSession(id=uuid.uuid4(), user_id=actor.user_id, started_at=AT, last_seen_at=AT)
    account_db.add(session)
    await account_db.commit()
    write = _write(scene, actor, _item(scene.slots[0], "accepted"))

    await record_history(account_db, write)
    await record_history(account_db, replace(write, account_session_id=session.id))
    await account_db.commit()

    events = await _stored(account_db, scene.slots[0])
    assert [e.account_session_id for e in events] == [None, session.id]
    assert {(e.actor_membership_id, e.actor_task_role) for e in events} == {
        (actor.membership_id, "reviewer")
    }


async def test_only_the_first_event_has_the_time(
    account_db: AsyncSession, scene: HistoryScene
) -> None:
    """三筆事件只有第一筆有耗時."""
    first, second = scene.slots
    items = (_item(second, "accepted"), _item(first, "accepted"), _item(first, "bypassed"))

    await record_history(account_db, _write(scene, scene.reviewer, *items))
    await account_db.commit()

    events = await _stored(account_db, second, first)
    assert [(e.started_at, e.lead_time_ms) for e in events] == [
        (AT, 60_000),
        (None, None),
        (None, None),
    ]


async def test_a_time_that_could_not_be_measured_is_stored_as_a_beginning_alone(
    account_db: AsyncSession, scene: HistoryScene
) -> None:
    """量不到時是未知而不是推估值: also after the session it was done in has ended."""
    actor = scene.annotators[0]
    session = AccountSession(id=uuid.uuid4(), user_id=actor.user_id, started_at=AT, last_seen_at=AT)
    account_db.add(session)
    await account_db.commit()
    write = _write(scene, actor, _item(scene.slots[0], "submitted"), at=minutes(9))
    write = replace(write, timing=WorkTiming.unknown(AT), account_session_id=session.id)

    await record_history(account_db, write)
    await account_db.commit()
    await account_db.execute(
        update(AccountSession).where(AccountSession.id == session.id).values(revoked_at=minutes(30))
    )
    await account_db.commit()

    (event,) = await _stored(account_db, scene.slots[0])
    assert (event.started_at, event.lead_time_ms) == (AT, None)


async def test_the_longest_time_fits_the_column(
    account_db: AsyncSession, scene: HistoryScene
) -> None:
    write = _write(scene, scene.annotators[0], _item(scene.slots[0], "submitted"))

    await record_history(account_db, replace(write, timing=WorkTiming.measured(AT, 2_147_483_647)))
    await account_db.commit()

    assert (await _stored(account_db, scene.slots[0]))[0].lead_time_ms == 2_147_483_647


@pytest.mark.parametrize(
    ("action", "role", "column"),
    [
        ("draft_saved", "annotator", "annotation_record_id"),
        ("submitted", "annotator", "annotation_record_id"),
        ("modified", "reviewer", "review_revision_id"),
        ("accepted", "reviewer", "review_revision_id"),
        ("bypassed", "reviewer", "review_revision_id"),
        ("adjudicated", "reviewer", "arbitration_vote_id"),
        ("adjudicated", "project_leader", "arbitration_vote_id"),
        ("exception_resolved", "project_leader", "exception_resolution_id"),
        ("excluded", "project_leader", "exception_resolution_id"),
    ],
)
async def test_every_action_is_stored_with_its_source_in_its_own_column(
    account_db: AsyncSession, scene: HistoryScene, action: str, role: str, column: str
) -> None:
    """八種動作都能由對的角色寫入."""
    people = (scene.annotators[0], scene.reviewer, scene.leader)
    actor = next(person for person in people if person.role == role)
    source = uuid.uuid4()

    await record_history(
        account_db, _write(scene, actor, _item(scene.slots[0], action, source_id=source))
    )
    await account_db.commit()

    (event,) = await _stored(account_db, scene.slots[0])
    columns = (
        "annotation_record_id",
        "review_revision_id",
        "arbitration_vote_id",
        "exception_resolution_id",
    )
    assert (event.action, event.actor_task_role) == (action, role)
    assert {name: getattr(event, name) for name in columns} == dict.fromkeys(columns) | {
        column: source
    }


async def _freeze(db: AsyncSession, scene: HistoryScene, case: dict[str, Any]) -> None:
    """Let the scene's run have the output types and the dimensions of a shared case."""
    names = case["expectedDimensions"]
    configs: dict[str, Any] = {
        "single_dimension": {"dimension_name": "".join(names.get("single_dimension", []))},
        "multi_dimension": {"dimensions": [{"name": n} for n in names.get("multi_dimension", [])]},
    }
    kinds = [output["kind"] for output in case["payload"]["outputs"]]
    await set_config(db, scene.task_id, outputs=kinds, output_configs=configs)


async def test_every_output_type_keeps_its_answer_as_it_was_written(
    account_db: AsyncSession,
) -> None:
    """每一種輸出類型的作答都收: the complete answers of the shared list."""
    seen: set[str] = set()
    for case in COMPLETE_ANSWERS:
        payload = case["payload"]
        kinds = [output["kind"] for output in payload["outputs"]]
        scene = await add_scene(account_db)
        await _freeze(account_db, scene, case)
        slot = scene.slots[0]
        item = _item(slot, "submitted", snapshot=payload)

        await record_history(account_db, _write(scene, scene.annotators[0], item))
        await account_db.commit()

        assert (await _stored(account_db, slot))[0].result_snapshot == payload
        seen |= set(kinds)
    assert seen == set(OUTPUT_TYPE_CATALOG.keys())


def _bypassed(reason: str) -> dict[str, Any]:
    snapshot = answer("positive")
    snapshot["outputs"][0] = {
        "kind": "single_label",
        "value": None,
        "bypassed": True,
        "bypass_reason": reason,
    }
    return snapshot


def _without_entities() -> dict[str, Any]:
    snapshot = answer("positive")
    snapshot["outputs"][2]["value"]["spans"] = []
    return snapshot


def _one_dimension() -> dict[str, Any]:
    snapshot = answer("positive")
    del snapshot["outputs"][1]["value"]["scores"][1]
    return snapshot


def _third_dimension() -> dict[str, Any]:
    snapshot = answer("positive")
    snapshot["outputs"][1]["value"]["scores"].append({"dimension": "dominance", "value": 1})
    return snapshot


def _unregistered_key() -> dict[str, Any]:
    return answer("positive") | {marker("key"): marker("value")}


async def test_what_was_settled_may_have_no_reason_and_no_entry(
    account_db: AsyncSession, scene: HistoryScene
) -> None:
    """採用沒填理由的無法判定時成立; 逐項採用後什麼都不剩時成立."""
    slot = scene.slots[0]
    arbitrated = [
        _item(slot, "adjudicated", output_key=output, snapshot=snapshot)
        for output, snapshot in (
            ("single_label", _bypassed("")),
            ("entity_recognition", _without_entities()),
        )
    ]
    resolved = _item(slot, "exception_resolved", snapshot=_without_entities(), answer_changed=True)

    await record_history(account_db, _write(scene, scene.arbiter, *arbitrated))
    await record_history(account_db, _write(scene, scene.leader, resolved))
    await account_db.commit()

    snapshots = [event.result_snapshot for event in await _stored(account_db, slot)]
    assert snapshots == [_bypassed(""), _without_entities(), _without_entities()]


@pytest.mark.parametrize(
    "make",
    [lambda: _bypassed(""), lambda: _bypassed(" \n"), _without_entities],
    ids=["no-reason", "blank-reason", "no-entry"],
)
async def test_an_annotator_may_not_submit_that(
    account_db: AsyncSession, scene: HistoryScene, make: Callable[[], dict[str, Any]]
) -> None:
    """標記員送出無法判定卻沒有理由時拒絕; 標記員送出空的清單時拒絕."""
    item = _item(scene.slots[0], "submitted", snapshot=make())

    reason = await _refusal(account_db, _write(scene, scene.annotators[0], item))

    assert reason == "snapshot_shape"


@pytest.mark.parametrize("make", [_one_dimension, _third_dimension], ids=["missing", "extra"])
async def test_a_snapshot_has_exactly_the_dimensions_frozen_with_its_run(
    account_db: AsyncSession, scene: HistoryScene, make: Callable[[], dict[str, Any]]
) -> None:
    """評分的快照缺維度時拒絕; 單一爭議項的定案值 (the snapshot half)."""
    submitted = _write(
        scene, scene.annotators[0], _item(scene.slots[0], "submitted", snapshot=make())
    )
    settled = _write(scene, scene.arbiter, _item(scene.slots[0], "adjudicated", snapshot=make()))

    assert await _refusal(account_db, submitted) == "snapshot_shape"
    assert await _refusal(account_db, settled) == "snapshot_shape"


async def test_an_answer_to_an_output_type_the_run_does_not_have_is_refused(
    account_db: AsyncSession, scene: HistoryScene
) -> None:
    snapshot = answer("positive")
    scores = [{"dimension": "score", "value": 1}]
    snapshot["outputs"][1] |= {"kind": "single_dimension", "value": {"scores": scores}}

    write = _write(scene, scene.reviewer, _item(scene.slots[0], "modified", snapshot=snapshot))

    assert await _refusal(account_db, write) == "snapshot_shape"


@pytest.mark.parametrize(
    "order", [(0, 1), (0, 1, 2, 3), (1, 0, 2), ()], ids=["missing", "extra", "order", "empty"]
)
async def test_a_snapshot_has_exactly_the_outputs_frozen_with_its_run_in_their_order(
    account_db: AsyncSession, scene: HistoryScene, order: tuple[int, ...]
) -> None:
    """快照的輸出類型和凍結的設定不同時拒絕."""
    text = {"kind": "free_text", "value": {"text": "x"}, "bypassed": False, "bypass_reason": ""}
    every = [*answer("positive")["outputs"], text]
    snapshot = {"outputs": [every[number] for number in order]}
    submitted = _item(scene.slots[0], "submitted", snapshot=snapshot)
    settled = _item(scene.slots[0], "adjudicated", snapshot=snapshot)

    for write in (
        _write(scene, scene.annotators[0], submitted),
        _write(scene, scene.arbiter, settled),
    ):
        assert await _refusal(account_db, write) == "snapshot_shape"


async def test_a_refusal_tells_nothing_a_person_wrote(
    account_db: AsyncSession, scene: HistoryScene, caplog: pytest.LogCaptureFixture
) -> None:
    """拒絕的訊息不帶使用者的文字."""
    caplog.set_level(logging.DEBUG)
    item = _item(scene.slots[0], "modified", snapshot=_unregistered_key(), reason=marker("reason"))

    with pytest.raises(HistoryEntryError) as raised:
        await record_history(account_db, _write(scene, scene.reviewer, item))
    await account_db.rollback()

    assert str(raised.value) == "snapshot_shape modified"
    assert raised.value.__cause__ is None
    assert "CANARY" not in caplog.text


async def test_only_an_action_with_a_snapshot_reads_the_settings(
    account_db: AsyncSession, scene: HistoryScene, migrated_engine: AsyncEngine
) -> None:
    slot = scene.slots[0]

    async def sent(*items: HistoryItem) -> list[str]:
        with sent_statements(migrated_engine.sync_engine) as statements:
            await record_history(account_db, _write(scene, scene.reviewer, *items))
        await account_db.rollback()
        return statements

    without = await sent(_item(slot, "accepted", snapshot=None))
    with_two = await sent(_item(slot, "accepted"), _item(scene.slots[1], "accepted"))

    assert len(with_two) == len(without) + 1
    assert [s for s in with_two if "task_config_version" in s] != []
    assert [s for s in without if "task_config_version" in s] == []


async def test_a_handed_over_slot_keeps_its_numbers(
    account_db: AsyncSession, scene: HistoryScene
) -> None:
    slot = scene.slots[0]
    await add_event(account_db, slot, scene.annotators[0], "draft_saved", "before")
    await account_db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id == slot)
        .values(assignee_membership_id=scene.annotators[1].membership_id)
    )
    await account_db.commit()

    await record_history(account_db, _write(scene, scene.annotators[1], _item(slot, "draft_saved")))
    await account_db.commit()

    assert [e.event_no for e in await _stored(account_db, slot)] == [1, 2]
