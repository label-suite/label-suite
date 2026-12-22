"""Publishing leaks no item, seed, answer or revision note (Hard Rule 6; spec task-publication
"發布的回應與日誌不透露樣本與修訂紀錄", "每次發布寫恰好一筆狀態紀錄"; dataset-item-source "來源
只給版本、筆數、識別碼與能不能發布"; task-overview "讀取概覽只給專案負責人與審核員").

The source holds made-up protected values starting with ``CANARY-GOLD-`` next to its items,
and every revision note holds ``CANARY-note``. Each scan looks for the exact strings the
publication stored, so it is also shown that the strings are there to be found.
"""

import json
import logging
import uuid
from collections.abc import Callable, Iterator
from typing import Annotated, Any

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditEvent
from app.core.db import get_db
from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.models import (
    TaskAnnotationAssignment,
    TaskMembership,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialRound,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.run_selection import draw
from app.modules.task.service import TaskPublicationService, get_task_publication_service
from tests.support.agreement import sampling_body
from tests.support.browser import Browser
from tests.support.dataset_source import GOLD, ScriptedDatasetSource, item_ids
from tests.support.publications import (
    FIRST_ROUND,
    ReadyTask,
    StoredRun,
    add_ready_task,
    end_round,
    next_round,
    notes,
    official,
    overview_path,
    published,
    send_publication,
    status_records,
    stored_runs,
)
from tests.support.task_list import Role, sign_in
from tests.support.task_settings import create_task, detail_path, read_detail, sampling_path, send

pytestmark = pytest.mark.integration

Serve = Callable[[DatasetItemSource], None]
NOTE = "CANARY-note"
NOTES = notes(findings=f"{NOTE} findings", reason=f"{NOTE} reason")


@pytest.fixture
def source(serve_source: Serve) -> ScriptedDatasetSource:
    """Serve 100 items, 10 of them marked as made-up test data."""
    items = item_ids(100)
    scripted = ScriptedDatasetSource(items, test_items=frozenset(items[:10]))
    serve_source(scripted)
    return scripted


def _secrets(runs: list[StoredRun], source: ScriptedDatasetSource) -> set[str]:
    """Return every string no response, record or log may carry."""
    found = {NOTE, GOLD}
    for run in runs:
        found |= {run.cycle.selection_seed, run.snapshot.selected_item_digest}
        found |= {str(run.snapshot.id), run.run.publication_request_digest}
    for item in source.items:
        found |= {str(item), item.hex}
    return found


def _assert_clean(text: str, secrets: set[str]) -> None:
    leaked = [secret for secret in secrets if secret in text]
    assert leaked == []


def _said(response: httpx.Response) -> str:
    return response.text + json.dumps(dict(response.headers))


async def test_no_kind_of_answer_carries_an_item_or_a_note(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    source: ScriptedDatasetSource,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 每一種發布回應都找不到樣本與修訂紀錄."""
    caplog.set_level(logging.DEBUG)
    task = await add_ready_task(audit_client, audit_db)
    leader_membership = await audit_db.scalar(
        select(TaskMembership.user_id).where(
            TaskMembership.task_id == task.id, TaskMembership.task_role == "project_leader"
        )
    )
    assert leader_membership is not None
    audit_db.add(
        TaskMembership(
            id=uuid.uuid4(),
            task_id=task.id,
            user_id=leader_membership,
            task_role="annotator",
            membership_status="active",
        )
    )
    await audit_db.commit()
    await published(task)
    await end_round(audit_db, task.id)
    key = uuid.uuid4()
    body = next_round(1, NOTES)

    invalid = await send_publication(
        task.leader, task.id, next_round(1, {**NOTES, "guidelineChangeSummary": NOTE})
    )
    created = await send_publication(task.leader, task.id, body, key=key)
    replayed = await send_publication(task.leader, task.id, body, key=key)
    changed = await send_publication(task.leader, task.id, body)
    conflict = await send_publication(task.leader, task.id, official(1), key=key)

    responses = [invalid, created, replayed, changed, conflict]
    assert [r.status_code for r in responses] == [400, 201, 200, 409, 409]
    runs = await stored_runs(audit_db, task.id)
    secrets = _secrets(runs, source)
    assert runs[1].round is not None
    assert runs[1].round.prior_round_findings == NOTES["priorRoundFindings"]
    members = {str(member) for run in runs for member in run.assignees}
    for response in responses:
        _assert_clean(_said(response), secrets | members)
    logged = "\n".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    assert "runPublished" in logged
    _assert_clean(logged, secrets)
    lines = [r.getMessage() for r in caplog.records if r.name == "app.modules.task.publication"]
    assert lines == [
        f"runPublished task={task.id} run={run.run.id} kind=dry_run items=20" for run in runs
    ]


async def test_the_overview_carries_no_item_and_no_seed(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    matrix_db: AsyncEngine,
    source: ScriptedDatasetSource,
) -> None:
    """Scenario: 概覽的回應找不到樣本與種子."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    await published(task, next_round(1, NOTES))
    roles = (Role(task.id, "annotator"), Role(task.id, "reviewer"))
    both = await sign_in(audit_client, audit_db, "both@example.com", *roles)
    runs = await stored_runs(audit_db, task.id)
    people = {str(run.run.created_by_user_id) for run in runs}
    people |= {str(member) for run in runs for member in run.assignees}

    for reader in (task.leader, both):
        response = await reader.request("GET", overview_path(task.id))
        assert response.status_code == 200, response.text
        assert len(response.json()["data"]["rounds"]) == 2
        _assert_clean(_said(response), _secrets(runs, source) | people)


def _paths(body: Any, prefix: str = "") -> Iterator[str]:
    if isinstance(body, dict):
        for name, child in body.items():
            yield f"{prefix}.{name}"
            yield from _paths(child, f"{prefix}.{name}")
    elif isinstance(body, list):
        for child in body:
            yield from _paths(child, f"{prefix}[]")


OPEN_READS = (
    "/api/v1/tasks",
    "/api/v1/task-list-access",
    "/api/v1/task-role-summary",
    "/api/v1/dashboard-entry-access",
)


async def _open_reads(browser: Browser) -> tuple[list[set[str]], str]:
    fields, text = [], ""
    for path in OPEN_READS:
        response = await browser.request("GET", path)
        assert response.status_code == 200, response.text
        fields.append(set(_paths(response.json())))
        text += _said(response)
    return fields, text


async def test_an_assigned_annotator_finds_nothing_of_the_publication(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    matrix_db: AsyncEngine,
    source: ScriptedDatasetSource,
) -> None:
    """Scenario: 標記員讀得到的地方沒有發布的內容."""
    task = await add_ready_task(audit_client, audit_db, annotators=2)
    annotator = await sign_in(audit_client, audit_db, "n@example.com", Role(task.id, "annotator"))
    before, _ = await _open_reads(annotator)

    await published(task)
    await end_round(audit_db, task.id)
    await published(task, next_round(1, NOTES))

    runs = await stored_runs(audit_db, task.id)
    secrets = _secrets(runs, source)
    after, text = await _open_reads(annotator)
    assert after == before
    _assert_clean(text, secrets)
    for path in (f"/api/v1/tasks/{task.id}", overview_path(task.id), detail_path(task.id)):
        response = await annotator.request("GET", path)
        assert response.status_code == 403, path
        _assert_clean(_said(response), secrets)
    refused = await send_publication(annotator, task.id, next_round(2, NOTES))
    assert refused.status_code == 403
    _assert_clean(_said(refused), secrets)


async def test_the_status_record_holds_no_text_item_or_count(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S260] Scenario: 紀錄不含答案."""
    task = await add_ready_task(audit_client, audit_db)
    turned_off = await _turn_isolation_off(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    await published(task, next_round(1, NOTES))

    records = await status_records(audit_db, task.id)
    runs = await stored_runs(audit_db, task.id)
    isolation = await audit_db.scalar(
        select(AuditEvent).where(
            AuditEvent.task_id == turned_off, AuditEvent.action == "task.isolation_changed"
        )
    )

    assert isolation is not None
    assert len(records) == 2
    assert records[1].payload_summary == {
        "changes": {"status": {"from": "waiting_iaa_confirmation", "to": "dry_run_in_progress"}},
        "details": {"reason_code": "dry_run_published"},
    }
    assert records[1].actor_user_id == runs[1].run.created_by_user_id
    assert records[1].occurred_at == runs[1].run.created_at
    for record in (*records, isolation):
        assert record.pii_values is None
        text = json.dumps(record.payload_summary)
        assert "20" not in text
        _assert_clean(text, _secrets(runs, source) | {"password", "token"})


async def _turn_isolation_off(client: httpx.AsyncClient, db: AsyncSession) -> uuid.UUID:
    """Turn data isolation off in another draft, as its project leader; return the task."""
    leader, task_id = await create_task(client, db)
    body = sampling_body(
        await read_detail(leader, task_id), isolationEnabled=False, confirmIsolationOff=True
    )
    response = await send(leader, "PUT", sampling_path(task_id), body)
    assert response.status_code == 200, response.text
    return task_id


async def test_a_refusal_and_a_repeat_write_no_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 被拒絕與重送不寫紀錄."""
    task = await add_ready_task(audit_client, audit_db)
    key = uuid.uuid4()
    await published(task, key=key)

    refused = await send_publication(task.leader, task.id)
    repeated = await send_publication(task.leader, task.id, key=key)
    await end_round(audit_db, task.id)
    invalid = await send_publication(
        task.leader,
        task.id,
        {"kind": "dry_run", "cycleNo": 1, "latestRoundNo": 1, "revisionNotes": None},
    )

    assert [r.status_code for r in (refused, repeated, invalid)] == [409, 200, 400]
    assert len(await status_records(audit_db, task.id)) == 1


# --- 來源另外持有的受保護內容 -----------------------------------------------------------

PUBLICATION_MODELS = (
    TaskRunCycle,
    TaskSampleSnapshot,
    TaskTrialRound,
    TaskRun,
    TaskRunItem,
    TaskAnnotationAssignment,
    AuditEvent,
)


async def _everything_stored(db: AsyncSession) -> str:
    """Return every publication and audit row as text."""
    await db.commit()
    rows = []
    for model in PUBLICATION_MODELS:
        rows += [str(tuple(row)) for row in await db.execute(select(model.__table__))]
    return "\n".join(rows)


async def test_nothing_protected_reaches_a_publication(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    source: ScriptedDatasetSource,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """[03-03-S274] Scenario: 抽樣讀不到答案."""
    caplog.set_level(logging.DEBUG)
    task = await add_ready_task(audit_client, audit_db)

    response = await send_publication(task.leader, task.id)

    assert response.status_code == 201, response.text
    (run,) = await stored_runs(audit_db, task.id)
    assert draw(source.items, frozenset(), run.cycle.selection_seed, 20) == run.items
    assert all(GOLD in text for text in source.protected[run.items[0]].values())
    stored = await _everything_stored(audit_db)
    assert str(run.items[0]) in stored
    logged = "\n".join(f"{record.getMessage()} {record.__dict__}" for record in caplog.records)
    for text in (stored, logged, _said(response)):
        assert GOLD not in text


@pytest.fixture
def same_seed(app: FastAPI, source: ScriptedDatasetSource) -> Iterator[None]:
    """Open every cycle with the same seed."""

    def service(db: Annotated[AsyncSession, Depends(get_db)]) -> TaskPublicationService:
        return TaskPublicationService(
            db, source=source, catalog=OUTPUT_TYPE_CATALOG, seeds=lambda: "5" * 32
        )

    # nosemgrep: label-suite-test-dependency-overrides -- T4 a fixed seed to compare two draws
    app.dependency_overrides[get_task_publication_service] = service
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 a fixed seed to compare two draws
    app.dependency_overrides.pop(get_task_publication_service, None)


async def test_marking_items_as_test_data_changes_nothing(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    source: ScriptedDatasetSource,
    same_seed: None,
) -> None:
    """[03-03-S275] Scenario: 清單不帶測試集標記."""
    lists = []
    for marked in (frozenset(source.items[:10]), frozenset[uuid.UUID]()):
        source.test_items = marked
        task: ReadyTask = await add_ready_task(audit_client, audit_db)
        await published(task, FIRST_ROUND)
        lists.append((await stored_runs(audit_db, task.id))[0].items)

    assert lists[0] == lists[1]
    assert {column.name for column in TaskRunItem.__table__.columns} == {
        "task_run_id",
        "dataset_item_id",
        "task_run_cycle_id",
        "list_position",
    }
