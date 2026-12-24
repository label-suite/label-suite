"""What saving and submitting leaves (spec annotation-submission "一次寫入全部成立或什麼都不留",
"草稿做到哪裡存到哪裡", "整合時實體的無法判定連帶關係", "內容相同就不多寫", "已送出的可以改了再送",
"送出後說得出下一筆").

Through the real routes, on both databases. What is refused is in
``test_annotation_writes_refused.py``.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.modules.task.answer_revision import decode
from app.modules.task.models import TaskMembership
from app.modules.task.work_states import AnnotationRecordStatus
from tests.factories.tasks import add_membership
from tests.support.annotation_list import DRAFT, SENT, UNTOUCHED, exclude_slot, work_on
from tests.support.annotation_writes import (
    STARTED,
    Action,
    Desk,
    add_desk,
    label,
    output,
    served_at,
    stored,
)
from tests.support.leak_scan import sent_statements
from tests.support.task_list import user_id_of

pytestmark = pytest.mark.integration

ENTITIES, RELATIONS, SCORE = "entity_recognition", "relation_identification", "single_dimension"
ANN = {"text": "Ann", "start": 0, "end": 3}
BOB = {"text": "Bob", "start": 8, "end": 11}
MET = {"text": "met", "start": 4, "end": 7}
ENTITY_ANSWER = output(
    ENTITIES, {"spans": [{"label": "target", **ANN}, {"label": "aspect", **BOB}]}
)
RELATION_ANSWER = output(RELATIONS, {"triples": [{"subject": ANN, "relation": MET, "object": BOB}]})


def _kept(answer: dict[str, Any]) -> dict[str, Any]:
    """Return an answer to one output type under the stored key names."""
    return {
        "kind": answer["outputType"],
        "value": answer["value"],
        "bypassed": answer["bypassed"],
        "bypass_reason": answer["bypassReason"],
    }


async def test_a_first_draft_leaves_a_record_an_event_and_the_last_activity(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    before = utc_now()
    desk = await add_desk(client, account_db)

    data = await desk.wrote("draft", label())

    [record], [event] = await desk.records(), await desk.events()
    assert set(data) == {"status", "savedAt", "revision"}
    assert data["status"] == record.status == "saved"
    assert datetime.fromisoformat(data["savedAt"]) == record.saved_at.replace(
        microsecond=record.saved_at.microsecond // 1000 * 1000
    )
    assert (record.version, record.submitted_at, record.abandoned_at) == (1, None, None)
    assert record.answer_payload == {"outputs": [_kept(label())]}
    assert record.author_membership_id == event.actor_membership_id == desk.mine.member
    assert (decode(data["revision"]).record_id, decode(data["revision"]).version) == (record.id, 1)
    assert (event.action, event.actor_task_role, event.event_no) == ("draft_saved", "annotator", 1)
    assert (event.reason, event.result_snapshot, event.output_key) == ("", None, None)
    assert event.account_session_id is not None
    assert (event.started_at, event.lead_time_ms) == (datetime.fromisoformat(STARTED), 42_000)
    assert event.occurred_at == record.saved_at >= before
    member = await account_db.get_one(TaskMembership, desk.mine.member, populate_existing=True)
    assert member.last_activity_at is not None
    assert before <= member.last_activity_at <= record.saved_at


async def test_a_submission_leaves_a_snapshot_and_names_the_next_item(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    desk = await add_desk(client, account_db, texts=["one", "two"])
    await desk.wrote("draft", label("neutral"))

    data = await desk.wrote("submission", label())

    [record], events = await desk.records(), await desk.events()
    assert set(data) == {"status", "savedAt", "revision", "nextItemId"}
    assert (data["status"], data["nextItemId"]) == ("submitted", str(desk.items[1]))
    assert (record.status, record.version) == ("submitted", 2)
    assert record.submitted_at == record.saved_at == events[1].occurred_at
    assert [event.action for event in events] == ["draft_saved", "submitted"]
    assert events[1].result_snapshot == record.answer_payload == {"outputs": [_kept(label())]}
    assert events[1].annotation_record_id == record.id


async def test_a_draft_keeps_what_is_not_complete(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒答完也存得下."""
    desk = await add_desk(client, account_db, "single_label", SCORE, ENTITIES)
    answers = [label(), output(SCORE), output(ENTITIES, bypassed=True)]

    await desk.wrote("draft", *answers)

    [record] = await desk.records()
    assert record.answer_payload == {"outputs": [_kept(each) for each in answers]}


async def test_entities_and_relations_are_two_answers(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S118] Scenario: 整合模式仍各自記錄."""
    desk = await add_desk(client, account_db, ENTITIES, RELATIONS)

    await desk.wrote("submission", ENTITY_ANSWER, RELATION_ANSWER)

    [record], [event] = await desk.records(), await desk.events()
    assert record.answer_payload == {"outputs": [_kept(ENTITY_ANSWER), _kept(RELATION_ANSWER)]}
    assert event.result_snapshot == record.answer_payload


PAIR: dict[str, Any] = {
    "input_type": "item_pair",
    "item_names": ["前提", "假設"],
    "field_role_map": {"id": "input", "text": "input"},
}


async def test_the_ends_of_a_relation_may_be_in_the_two_texts_of_a_pair(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S291] Scenario: 配對任務的三元組兩端可以跨段. The first text is the ``id``."""
    desk = await add_desk(client, account_db, ENTITIES, RELATIONS, config=PAIR)
    first = {"text": "r0", "start": 0, "end": 2, "segment": 0}
    second = {**ANN, "segment": 1}
    entities = output(
        ENTITIES, {"spans": [{"label": "target", **first}, {"label": "aspect", **second}]}
    )
    relation = {"subject": first, "relation": {**MET, "segment": 1}, "object": second}
    relations = output(RELATIONS, {"triples": [relation]})

    for action, status in (("draft", "saved"), ("submission", "submitted")):
        await desk.wrote("draft" if action == "draft" else "submission", entities, relations)
        [record] = await desk.records()
        assert record.status == status
        assert record.answer_payload["outputs"][1]["value"]["triples"] == [relation]


async def test_a_relation_needs_no_type(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S110] Scenario: 關係類型是選填."""
    config = {"output_configs": {RELATIONS: {"relation_types": ["met"], "allow_bypass": True}}}
    desk = await add_desk(client, account_db, RELATIONS, config=config)

    await desk.wrote("submission", RELATION_ANSWER)

    [record] = await desk.records()
    [triple] = record.answer_payload["outputs"][0]["value"]["triples"]
    assert set(triple) == {"subject", "relation", "object"}


@pytest.mark.parametrize("score", [3.4, 3.40000001])
async def test_a_score_between_two_steps_stays_what_it_is(
    client: httpx.AsyncClient, account_db: AsyncSession, score: float
) -> None:
    """[04-02-S317] Scenario: 預填的非級距小數照樣接受."""
    desk = await add_desk(client, account_db, SCORE)

    await desk.wrote(
        "submission", output(SCORE, {"scores": [{"dimension": "score", "value": score}]})
    )

    [record], [event] = await desk.records(), await desk.events()
    assert record.answer_payload["outputs"][0]["value"]["scores"][0]["value"] == score
    assert event.result_snapshot == record.answer_payload


async def test_bypassed_entities_bypass_the_relations_for_the_same_reason(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S326] Scenario: 實體的無法判定連帶關係並共用理由."""
    desk = await add_desk(client, account_db, ENTITIES, RELATIONS)
    bypassed = output(ENTITIES, bypassed=True, reason="The text is cut off")

    await desk.wrote("submission", bypassed, RELATION_ANSWER)

    [record], [event] = await desk.records(), await desk.events()
    follows = output(RELATIONS, bypassed=True, reason="The text is cut off")
    assert record.answer_payload == {"outputs": [_kept(bypassed), _kept(follows)]}
    assert event.result_snapshot == record.answer_payload


FIRST = datetime(2026, 12, 22, 2, 0, tzinfo=UTC)
AGAIN = datetime(2026, 12, 23, 6, 5, tzinfo=UTC)


async def _submitted_at(app: FastAPI, desk: Desk, when: datetime, *answers: Any) -> dict[str, Any]:
    with served_at(app, lambda: when):
        return await desk.wrote("submission", *answers)


@pytest.mark.parametrize("was_reviewer", [False, True], ids=["only annotator", "once a reviewer"])
async def test_a_submitted_answer_can_be_changed_and_submitted_again(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession, was_reviewer: bool
) -> None:
    """[04-02-S396] Scenario: 已送出的那一筆改了可以再送一次, (3) and (5)."""
    desk = await add_desk(client, account_db, texts=["one", "two", "three"])
    if was_reviewer:
        user_id = await user_id_of(account_db, "caller@example.com")
        role = await add_membership(
            account_db,
            task_id=desk.mine.task.id,
            user_id=user_id,
            task_role="reviewer",
            membership_status="disabled",
        )
        role.updated_at = FIRST - timedelta(hours=1)
        await account_db.commit()
    await _submitted_at(app, desk, FIRST, label())
    [first] = await desk.records()
    first_id = first.id

    data = await _submitted_at(app, desk, AGAIN, label("negative"))

    [record], events = await desk.records(), await desk.events()
    assert (record.id, record.version, record.status) == (first_id, 2, "submitted")
    assert (record.submitted_at, record.saved_at) == (FIRST, AGAIN)
    assert record.answer_payload == {"outputs": [_kept(label("negative"))]}
    assert [(e.action, e.occurred_at) for e in events] == [
        ("submitted", FIRST),
        ("submitted", AGAIN),
    ]
    assert events[1].result_snapshot == record.answer_payload
    assert data["savedAt"] == "2026-12-23T06:05:00.000Z"
    assert data["nextItemId"] == str(desk.items[1])


async def test_submitting_the_same_again_writes_nothing_and_goes_on(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 已送出的那一筆改了可以再送一次 (4); 重送只有一筆已送出, one after the other."""
    desk = await add_desk(client, account_db, texts=["one", "two"])
    unread = await desk.revision()
    first = await _submitted_at(app, desk, FIRST, label())
    before = await stored(account_db)

    with served_at(app, lambda: AGAIN):
        again = await desk.wrote("submission", label())
        # The answer to the first one was lost, so the browser still has the old revision.
        lost = await desk.wrote("submission", label(), revision=unread)

    assert again == lost == first
    assert await stored(account_db) == before


async def test_the_same_draft_again_writes_nothing_and_the_first_always_does(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S404] Scenario: 沒改就不多寫，第一次一定寫."""
    desk = await add_desk(client, account_db)
    with served_at(app, lambda: FIRST):
        first = await desk.wrote("draft", output("single_label"))
    before = await stored(account_db)

    with served_at(app, lambda: AGAIN):
        again = await desk.wrote("draft", output("single_label"))

    assert len(await desk.events()) == 1
    assert again == first
    assert await stored(account_db) == before


async def test_the_same_content_as_a_submission_is_written(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The content is the same but not what it is: a draft becomes a submission."""
    desk = await add_desk(client, account_db)
    await desk.wrote("draft", label())

    await desk.wrote("submission", label(), revision=await desk.revision())

    [record] = await desk.records()
    assert (record.status, record.version) == ("submitted", 2)


@pytest.mark.parametrize(
    ("states", "sent", "following"),
    [
        ([UNTOUCHED, UNTOUCHED, SENT, DRAFT, UNTOUCHED], 1, 3),
        ([SENT, UNTOUCHED, SENT, SENT, UNTOUCHED], 4, 1),
        ([SENT, SENT, DRAFT, SENT, SENT], 2, None),
    ],
    ids=["the next one, a draft too", "from the start", "all are submitted"],
)
async def test_the_next_item_is_the_first_that_is_not_submitted(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    states: list[AnnotationRecordStatus | None],
    sent: int,
    following: int | None,
) -> None:
    """Scenario: 往後找再從頭找."""
    desk = await add_desk(client, account_db, texts=["a", "b", "c", "d", "e"])
    await work_on(account_db, desk.mine.task.id, desk.round, states)

    data = await desk.wrote("submission", label(), number=sent)

    assert data["nextItemId"] == (None if following is None else str(desk.items[following]))


async def test_an_excluded_item_is_not_the_next_one(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    desk = await add_desk(client, account_db, texts=["a", "b", "c"])
    await exclude_slot(account_db, desk.round.slots[1])

    data = await desk.wrote("submission", label())

    assert data["nextItemId"] == str(desk.items[2])


@pytest.mark.parametrize(
    ("changes", "started_at", "lead_time_ms"),
    [
        ({"leadTimeMs": None}, STARTED, None),
        ({"leadTimeMs": -1}, STARTED, None),
        ({"leadTimeMs": 10**20}, STARTED, None),
        (
            {"startedAt": "2026-12-24T01:09:59.000Z", "leadTimeMs": 61_001},
            "2026-12-24T01:09:59Z",
            None,
        ),
        ({"startedAt": "2026-12-24T01:20:00.000Z"}, "2026-12-24T01:10:00Z", None),
        ({"startedAt": "1970-01-01T00:00:00.000Z"}, "1970-01-01T00:00:00Z", 42_000),
        ({"startedAt": "9999-12-31T23:59:59-14:00"}, "2026-12-24T01:10:00Z", None),
    ],
)
@pytest.mark.parametrize("action", ["draft", "submission"])
async def test_a_time_that_cannot_be_right_is_stored_as_unknown(
    app: FastAPI,
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    action: Action,
    changes: dict[str, Any],
    started_at: str,
    lead_time_ms: int | None,
) -> None:
    """Scenario: 耗時的每一種."""
    desk = await add_desk(client, account_db)

    with served_at(app, lambda: datetime(2026, 12, 24, 1, 10, tzinfo=UTC)):
        await desk.wrote(action, label(), **changes)

    [event] = await desk.events()
    assert (event.started_at, event.lead_time_ms) == (
        datetime.fromisoformat(started_at),
        lead_time_ms,
    )


async def test_an_answer_needs_only_the_one_row_of_its_author(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 送出不改變角色的時間; the task is not touched either."""
    desk = await add_desk(client, account_db)
    before = await stored(account_db)

    await desk.wrote("submission", label())

    _, _, members, slots, tasks = await stored(account_db)
    assert (slots, tasks) == (before[3], before[4])
    changed = [pair for pair in zip(before[2], members, strict=True) if pair[0] != pair[1]]
    [(old, new)] = changed
    columns = [column.name for column in TaskMembership.__table__.columns]
    assert [name for name, a, b in zip(columns, old, new, strict=True) if a != b] == [
        "last_activity_at"
    ]
    assert await account_db.scalar(
        select(TaskMembership.id).where(TaskMembership.id == desk.mine.member)
    )


async def test_no_write_locks_the_task(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Annotators of one task would wait for each other."""
    desk = await add_desk(client, account_db)

    with sent_statements(app.state.engine.sync_engine) as sent:
        await desk.wrote("draft", label())
        await desk.wrote("submission", label())

    statements = [" ".join(statement.split()) for statement in sent]
    locking = [each for each in statements if "FOR UPDATE" in each or "FOR NO KEY" in each]
    assert not [each for each in statements if each.startswith("UPDATE task ")]
    assert not [each for each in locking if "FROM task " in each or "FROM task_run" in each]
    if account_db.get_bind().dialect.name != "sqlite":
        assert locking


async def test_a_write_locks_the_other_roles_then_reads_the_clock_then_locks_the_slot(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The order of design D2 and D3, which whoever locks the same rows has to keep as well.

    A role that ended while the write waited for it would else be dated after the answer.
    """
    desk = await add_desk(client, account_db)
    read_at: list[int] = []

    with sent_statements(app.state.engine.sync_engine) as sent:

        def clock() -> datetime:
            read_at.append(len(sent))
            return utc_now()

        with served_at(app, clock):
            await desk.wrote("submission", label())

    [touched] = [n for n, each in enumerate(sent) if each.startswith("UPDATE task_membership ")]
    after = list(enumerate(sent))[touched + 1 :]
    [roles] = [n for n, each in after if each.startswith("SELECT task_membership.membership_st")]
    slot = min(n for n, each in after if each.startswith("SELECT task_annotation_assignment.id"))
    # A reading at ``n`` came after the first ``n`` statements.
    assert roles < read_at[-1] <= slot


async def test_the_next_item_is_looked_for_after_the_commit(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """It can take a second in a long list, and nobody else may have to wait for it (D6)."""
    desk = await add_desk(client, account_db, texts=["one", "two"])
    engine, commits = app.state.engine.sync_engine, []

    with sent_statements(engine) as sent:

        def commit(_conn: object) -> None:
            commits.append(len(sent))

        event.listen(engine, "commit", commit)
        try:
            await desk.wrote("submission", label())
        finally:
            event.remove(engine, "commit", commit)

    [written] = [n for n, each in enumerate(sent) if "INSERT INTO annotation_history_event" in each]
    searches = [n for n, each in enumerate(sent) if "ORDER BY task_run_item.list_position" in each]
    assert searches
    assert any(written < commit_at <= min(searches) for commit_at in commits)


async def test_the_last_first_submission_is_told(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Neither a draft nor changing an answer tells it; a failure stays inside."""
    told: list[tuple[uuid.UUID, ...]] = []

    async def tell(*what: uuid.UUID) -> None:
        told.append(what)
        raise RuntimeError("nobody listens")

    desk = await add_desk(client, account_db, texts=["one", "two"])
    with served_at(app, all_submitted=tell):
        await desk.wrote("submission", label())
        await desk.wrote("submission", label())
        await desk.wrote("draft", label(), number=1)
        assert told == []
        await desk.wrote("submission", label(), number=1)
        assert told == [(desk.mine.task.id, desk.round.run_id, desk.mine.member)]
        await desk.wrote("submission", label("neutral"), number=1)

    assert len(told) == 1
    assert [record.status for record in await desk.records()] == ["submitted", "submitted"]


async def test_sending_again_tells_what_a_failed_search_left_untold(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The answer is stored when the search fails, so only the same content again can tell it."""
    told: list[tuple[uuid.UUID, ...]] = []

    async def tell(*what: uuid.UUID) -> None:
        told.append(what)

    def fail(_conn: object, _cursor: object, statement: str, *_rest: object) -> None:
        if "ORDER BY task_run_item.list_position" in " ".join(statement.split()):
            raise RuntimeError("the search failed")

    desk = await add_desk(client, account_db)
    unread, engine = await desk.revision(), app.state.engine.sync_engine
    with served_at(app, all_submitted=tell):
        event.listen(engine, "before_cursor_execute", fail)
        try:
            assert (await desk.send("submission", label())).status_code == 500
        finally:
            event.remove(engine, "before_cursor_execute", fail)
        assert told == []
        assert [record.status for record in await desk.records()] == ["submitted"]

        again = await desk.wrote("submission", label(), revision=unread)

        assert again["nextItemId"] is None
        assert told == [(desk.mine.task.id, desk.round.run_id, desk.mine.member)]
        assert [each.action for each in await desk.events()] == ["submitted"]

        await desk.wrote("submission", label("neutral"))

    assert len(told) == 1
