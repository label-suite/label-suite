"""A publication refused because test records have no answer (spec task-publication "缺答案的
位置只告訴按下發布的專案負責人"; dataset-item-source "測試集有紀錄缺答案時不能發布").

Telling which records lack an answer tells which are test data, so only the refusal of a
project leader who does not annotate the task may do it (05-03 Q21). Column names, values and
the file name carry a canary; no response, log line or audit record may hold one.
"""

import io
import json
import logging
import re
from collections.abc import Callable, Collection, Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditEvent
from app.core.config import Settings
from app.modules.dataset.service import AnswerGaps
from app.modules.task.dataset_items import DatasetBlockReason, DatasetItemSource
from app.modules.task.models import TaskMembership
from tests.factories.datasets import SourceFile, source_file, stored_items
from tests.factories.tasks import add_membership
from tests.support.dataset_source import ScriptedDatasetSource
from tests.support.publications import (
    NOTHING,
    ReadyTask,
    add_ready_task,
    left_behind,
    overview_path,
    published,
    send_publication,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in, stored_task, user_id_of
from tests.support.task_lock import held_task, start_waiting, touch

pytestmark = pytest.mark.integration

CANARY = "CANARY-GAP"
LABEL, SECOND, SPLIT = f"{CANARY}-label", f"{CANARY}-second", f"{CANARY}-split"
NOT_READY = ("", "dataset_not_ready")


def _file(rows: int, missing: Collection[int] = ()) -> SourceFile:
    """Return test data whose ``missing`` rows, counted from 1, have no answer."""
    records = [
        {"text": f"t{row}", LABEL: "" if row in missing else f"{CANARY}-value", SPLIT: "test"}
        for row in range(1, rows + 1)
    ]
    name = f"{CANARY}-file.json"
    return source_file(records, public=["text"], answer=[LABEL], split=[SPLIT], name=name)


def _sixty() -> list[SourceFile]:
    """Return three files: 40 records without an answer, none, and 20."""
    return [_file(45, range(1, 41)), _file(5), _file(30, range(11, 31))]


def _total(count: int) -> tuple[str, str]:
    return (f"dataset.missingAnswerTotal.{count}", "missing_answer_total")


def _gap(ordinal: int, row: int) -> tuple[str, str]:
    return (f"dataset.files.{ordinal}.records.{row}", "missing_answer")


async def _refused(db: AsyncSession, task: ReadyTask) -> list[tuple[str, str]]:
    """Publish R1, assert a refusal that wrote nothing and says no canary; return its items."""
    response = await send_publication(task.leader, task.id)
    body = assert_status(response, 400, "TASK_PUBLICATION_INVALID")
    assert CANARY not in response.text + str(response.headers)
    assert await left_behind(db) == NOTHING
    assert (await stored_task(db, task.id)).status == "draft"
    assert {error["location"] for error in body["errors"]} == {"body"}
    assert not any(c.isdigit() for error in body["errors"] for c in error["message"])
    return [(error["field"], error["code"]) for error in body["errors"]]


@contextmanager
def _statements(app: FastAPI) -> Iterator[list[str]]:
    engine: Engine = app.state.engine.sync_engine
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        seen.append(" ".join(statement.split()))

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)


# --- 測試集有紀錄缺答案時不能發布 -------------------------------------------------------


async def test_one_record_without_an_answer_stops_every_publication(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[05-03-S20] Scenario: 測試集沒答案就擋下發布."""
    task = await add_ready_task(audit_client, audit_db, files=[_file(100, {37})], sampling_value=10)

    for _ in range(20):
        assert await _refused(audit_db, task) == [NOT_READY, _total(1), _gap(1, 37)]


async def test_what_counts_as_an_answer(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[05-03-S62] Scenario: 怎樣算沒有答案."""

    def two_answers(first: str, second: str) -> SourceFile:
        rows = [{"text": "t", LABEL: "a", SECOND: "b", SPLIT: "test"} for _ in range(29)]
        rows.append({"text": "t", LABEL: first, SECOND: second, SPLIT: "test"})
        return source_file(rows, public=["text"], answer=[LABEL, SECOND], split=[SPLIT])

    split_only = source_file(
        [{"text": "t", SPLIT: "test"} for _ in range(30)], public=["text"], split=[SPLIT]
    )
    plain = source_file([{"text": "t"} for _ in range(30)], public=["text"])

    async def ready(file: SourceFile) -> ReadyTask:
        return await add_ready_task(audit_client, audit_db, files=[file])

    no_answer = await _refused(audit_db, await ready(two_answers("", " ")))
    no_column = await _refused(audit_db, await ready(split_only))
    assert no_answer == [NOT_READY, _total(1), _gap(1, 30)]
    assert no_column == [NOT_READY, _total(30), *(_gap(1, row) for row in range(1, 31))]
    for file in (two_answers("a", ""), plain):
        assert (await published(await ready(file)))["roundNo"] == 1


def _answers(*answers: dict[str, object], columns: Collection[str] = (LABEL,)) -> SourceFile:
    """Return 26 answered test records followed by one for each of ``answers``."""
    given = [dict.fromkeys(columns, "a")] * 26 + list(answers)
    rows = [{"text": "t", SPLIT: "test", **answer} for answer in given]
    return source_file(rows, public=["text"], answer=list(columns), split=[SPLIT])


def _all_empty() -> SourceFile:
    rows = [{"text": "t", LABEL: [], SPLIT: "test"}] * 30
    return source_file(rows, public=["text"], answer=[LABEL], split=[SPLIT])


@pytest.mark.parametrize(
    ("file", "rows"),
    [
        (_answers({LABEL: []}), []),
        (_all_empty(), []),
        (_answers({LABEL: [], SECOND: None}, columns=(LABEL, SECOND)), []),
        (_answers({LABEL: []}, {LABEL: None}), [28]),
        (_answers({LABEL: {}}), [27]),
        (_answers({}, {LABEL: ""}, {LABEL: " \u3000"}, {LABEL: "b"}), [27, 28, 29]),
    ],
    ids=["one", "every", "of-two-columns", "next-to-null", "an-object", "the-others"],
)
async def test_an_empty_list_is_an_answer(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, file: SourceFile, rows: list[int]
) -> None:
    """[05-03-S77] Scenario: 標準答案是空清單時算有答案."""
    task = await add_ready_task(audit_client, audit_db, files=[file])

    if rows:
        gaps = [NOT_READY, _total(len(rows)), *(_gap(1, row) for row in rows)]
        assert await _refused(audit_db, task) == gaps
    else:
        assert (await published(task))["roundNo"] == 1


async def test_an_empty_list_is_stored_as_the_answer(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    task = await add_ready_task(audit_client, audit_db, files=[_all_empty()])
    assert task.dataset is not None

    stored = await stored_items(audit_db, task.dataset.version_id)

    assert [item.answer for item in stored] == [{LABEL: []}] * 30


# --- 位置只告訴按下發布的專案負責人 -----------------------------------------------------


async def test_the_leader_is_told_the_total_and_the_first_fifty(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """[05-03-S60] Scenario: 缺答案時告訴負責人是哪幾筆."""
    task = await add_ready_task(audit_client, audit_db, files=_sixty())
    written = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)

    told = await _refused(audit_db, task)

    first = [_gap(1, row) for row in range(1, 41)]
    third = [_gap(3, row) for row in range(11, 21)]
    assert told == [NOT_READY, _total(60), *first, *third]
    logged = written.getvalue() + "\n".join(
        f"{record.getMessage()} {record.__dict__}" for record in caplog.records
    )
    audited = json.dumps(
        [row.payload_summary for row in await audit_db.scalars(select(AuditEvent))]
    )
    for text in (logged, audited):
        assert CANARY not in text
        assert not re.search(r"dataset\.files|missingAnswer|missing_answer|\brecords\.\d", text)


async def test_a_leader_who_also_annotates_is_told_the_total_only(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[05-03-S61] Scenario: 兼任標記員的負責人只看到總數."""
    task = await add_ready_task(audit_client, audit_db, files=_sixty(), annotators=2)
    leader = await sign_in(
        audit_client, audit_db, "both@example.com", Role(task.id, "project_leader")
    )
    both = await user_id_of(audit_db, "both@example.com")
    membership = await add_membership(
        audit_db, task_id=task.id, user_id=both, task_role="annotator"
    )
    task = ReadyTask(task.id, leader, task.annotators, task.reviewers, task.dataset)

    with _statements(app) as sent:
        assert await _refused(audit_db, task) == [NOT_READY, _total(60)]
    assert not any("missing_answer_rows" in statement for statement in sent)

    # Once the annotator role is switched off, the positions are told again.
    membership.membership_status = "disabled"
    audit_db.add(membership)
    await audit_db.commit()
    codes = [code for _, code in await _refused(audit_db, task)]
    assert codes[0] == "annotators_short"
    assert codes.count("missing_answer") == 50


@pytest.mark.parametrize("added", [True, False], ids=["added", "not-added"])
async def test_the_roles_held_at_the_lock_decide(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    added: bool,
) -> None:
    """Scenario: 兼任標記員的負責人只看到總數 (decided with the roles held at the lock).

    The other transaction locks the task, gives the leader the annotator role, or not, and
    commits; the publication was authorized before and waits for that lock.
    """
    task = await add_ready_task(audit_client, audit_db, files=_sixty())
    leader = await sign_in(
        audit_client, audit_db, "both@example.com", Role(task.id, "project_leader")
    )
    both = await user_id_of(audit_db, "both@example.com")
    membership = await add_membership(
        audit_db,
        task_id=task.id,
        user_id=both,
        task_role="annotator",
        membership_status="disabled",
    )
    changes = [touch(task.id)]
    if added:
        annotator = update(TaskMembership).where(TaskMembership.id == membership.id)
        changes.append(annotator.values(membership_status="active"))

    with _statements(app) as sent:
        async with held_task(migrated_engine, *changes):
            waiting = await start_waiting(migrated_engine, send_publication(leader, task.id))
        response = await waiting

    body = assert_status(response, 400, "TASK_PUBLICATION_INVALID")
    codes = [error["code"] for error in body["errors"]]
    assert codes[:2] == ["dataset_not_ready", "missing_answer_total"]
    assert codes[2:] == ([] if added else ["missing_answer"] * 50)
    assert any("missing_answer_rows" in statement for statement in sent) is not added


async def test_reviewers_and_annotators_are_told_nothing(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 審核員與標記員拿不到位置."""
    task = await add_ready_task(audit_client, audit_db, files=_sixty())
    reviewer = await sign_in(
        audit_client, audit_db, "reviewer@example.com", Role(task.id, "reviewer")
    )
    annotator = await sign_in(
        audit_client, audit_db, "annotator@example.com", Role(task.id, "annotator")
    )

    responses = [await send_publication(browser, task.id) for browser in (reviewer, annotator)]
    assert [response.status_code for response in responses] == [403, 403]
    responses.append(await reviewer.request("GET", overview_path(task.id)))
    responses.append(await task.leader.request("GET", overview_path(task.id)))
    assert [response.status_code for response in responses[2:]] == [200, 200]
    for response in responses:
        assert not re.search(r"(?i)missing.?answer|records\.|incomplete|" + CANARY, response.text)
    (option,) = responses[3].json()["data"]["publications"]
    assert [item for item in option["conditions"] if not item["met"]] == [
        {"key": "datasetReady", "met": False, "required": None, "actual": None}
    ]


# --- 只有這一種原因說出位置，也只有這時才讀 ---------------------------------------------


@pytest.mark.parametrize("reason", ["not_sealed", "withdrawn"])
async def test_another_reason_says_no_position(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    serve_source: Callable[[DatasetItemSource], None],
    reason: DatasetBlockReason,
) -> None:
    """Scenario: 資料集還沒準備好."""
    serve_source(ScriptedDatasetSource(block_reason=reason))
    task = await add_ready_task(audit_client, audit_db, files=_sixty())

    with _statements(app) as sent:
        assert await _refused(audit_db, task) == [NOT_READY]

    _assert_only_whether(sent)


async def test_nothing_else_reads_how_many_or_which(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """成功的發布與概覽都沒有查詢取到缺答案的筆數與行序."""
    complete = await add_ready_task(audit_client, audit_db, files=[_file(30)])
    short = await add_ready_task(audit_client, audit_db, files=_sixty())

    with _statements(app) as sent:
        await published(complete)
        for task in (complete, short):
            response = await task.leader.request("GET", overview_path(task.id))
            assert response.status_code == 200, response.text

    assert any("missing_answer_count" in statement for statement in sent)
    _assert_only_whether(sent)


def _assert_only_whether(sent: list[str]) -> None:
    """Assert that the statements ask of missing answers only whether there are any."""
    for statement in sent:
        assert "missing_answer_rows" not in statement
        assert "dataset_item_private" not in statement
        rest = re.sub(r"missing_answer_count > ", "", statement)
        assert "missing_answer_count" not in rest


def test_the_gaps_stay_out_of_their_repr() -> None:
    assert "7" not in repr(AnswerGaps(total=7, positions=((1, 77),)))
