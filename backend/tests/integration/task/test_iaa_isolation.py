"""An annotator reaches nothing about the IAA computation (design D10; Hard Rule 6).

Spec ``iaa-calculation`` "計算狀態與結果只給專案負責人與審核員". The one place that carries a
round's computation status and its result is the overview, and the one that starts a
computation is the retry; an annotator and a non-member are refused both. The other endpoints
gain nothing: the same annotator reads every task and dashboard endpoint before and after the
rounds exist, and the exported document is searched by name. Only names are searched, never the
whole text: the status value ``waiting_iaa_confirmation`` is no leak. Each search is also run on
a sample that holds ``iaaStatus``, to show that it can fail.
"""

import json
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.iaa_calculation import PermanentIaaError
from app.modules.task.iaa_calculators import IaaCalculatorSelector
from app.modules.task.models import Submission
from app.modules.task.service import IaaComputationService
from app.scripts.export_openapi import main
from tests.conftest import make_test_database_settings
from tests.support.browser import Browser
from tests.support.iaa import (
    RoundCase,
    ScriptedCalculator,
    add_iaa_task,
    add_job,
    add_round,
    round_state,
    scripted_selector,
    value,
    worker_app,
)
from tests.support.lifecycle import send_retry
from tests.support.publications import overview_path
from tests.support.task_list import Role, set_task_cell, sign_in
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

COMPUTATION_DETAILS = ("stand_in", "stand-in/1", "unsupported_shape", "scripted/1")
"""What nobody is told: reasons, failure codes and algorithms."""

FORBIDDEN_TEXT = ("0.8231", *COMPUTATION_DETAILS)
"""What an annotator is not told either: the value."""

IAA_NAMES = (
    "iaaStatus",
    "/api/v1/tasks/{taskId}/task-iaa-retries",
    "createTaskIaaRetry",
    "TaskIaaRetryCreate",
    "TaskIaaRetryData",
    "TaskIaaRetryDataResponse",
)
"""Every name of the exported document that holds ``iaa``: a round's status and the retry."""

SHARED_READS = (
    "/api/v1/tasks",
    "/api/v1/task-list-access",
    "/api/v1/task-role-summary",
    "/api/v1/dashboard-entry-access",
)


def _field_paths(body: Any, prefix: str = "") -> Iterator[str]:
    """Yield the path of every field of a JSON body; list items share one path."""
    if isinstance(body, dict):
        for name, child in body.items():
            yield f"{prefix}.{name}"
            yield from _field_paths(child, f"{prefix}.{name}")
    elif isinstance(body, list):
        for child in body:
            yield from _field_paths(child, f"{prefix}[]")


def _names_iaa(names: Iterator[str] | list[str]) -> list[str]:
    return [name for name in names if "iaa" in name.lower()]


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _read_all(
    annotator: Browser, task_ids: list[uuid.UUID]
) -> dict[str, tuple[int, set[str]]]:
    """Read every endpoint; return each status and field set, and refuse forbidden text."""
    seen: dict[str, tuple[int, set[str]]] = {}
    for path in (*SHARED_READS, *(f"/api/v1/tasks/{task_id}" for task_id in task_ids)):
        response = await annotator.request("GET", path)
        for text in FORBIDDEN_TEXT:
            assert text not in response.text, path
        fields = set(_field_paths(response.json()))
        assert _names_iaa(sorted(fields)) == [], path
        seen[path] = (response.status_code, fields)
    return seen


async def test_an_annotator_reads_the_same_fields_with_and_without_computed_rounds(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    worker: LabelSuiteCelery,
) -> None:
    """Scenario: 以標記員身分到不了計算狀態與結果."""
    created = [
        await add_iaa_task(account_db, email=f"leader{index}@example.com") for index in range(3)
    ]
    task_ids = [task_id for task_id, _ in created]
    annotator = await sign_in(
        client, account_db, "n@example.com", *(Role(task_id, "annotator") for task_id in task_ids)
    )
    # Annotating never opens the task details, whatever the stored matrix says; a member who
    # also reviews reads them, so their body is guarded too.
    await set_task_cell(matrix_db, "annotator", "task.detail.view", True)
    both = await sign_in(
        client,
        account_db,
        "both@example.com",
        *(Role(task_id, role) for task_id in task_ids for role in ("annotator", "reviewer")),
    )
    before = [await _read_all(reader, task_ids) for reader in (annotator, both)]
    outsider = await sign_in(client, account_db, "o@example.com")
    details = [f"/api/v1/tasks/{task_id}" for task_id in task_ids]
    assert [before[0][path][0] for path in (*SHARED_READS, *details)] == [200] * 4 + [403] * 3
    assert {status for status, _ in before[1].values()} == {200}

    selectors = [
        scripted_selector(ScriptedCalculator([value(0.8231)]), "single_label"),
        scripted_selector(
            ScriptedCalculator([PermanentIaaError("unsupported_shape")]), "single_label"
        ),
        scripted_selector(ScriptedCalculator([value(1.0)]), "single_label", stand_in_enabled=True),
    ]
    cases = [
        await _computed(worker, account_db, owner, selector)
        for owner, selector in zip(created, selectors, strict=True)
    ]
    states = [await round_state(account_db, case) for case in cases]
    assert [state.status for state in states] == ["done", "failed", "done"]
    assert "0.8231" in json.dumps(states[0].result.payload if states[0].result else None)

    assert [await _read_all(reader, task_ids) for reader in (annotator, both)] == before
    for task_id in task_ids:
        await _refused_overview(annotator, task_id, 403)
        await _refused_overview(outsider, task_id, 404)
    failed, jobs = task_ids[1], await _job_count(account_db)
    for reader, status in ((annotator, 403), (outsider, 404)):
        _assert_silent(await send_retry(reader, failed), status)
    assert await _job_count(account_db) == jobs


async def _refused_overview(reader: Browser, task_id: uuid.UUID, status: int) -> None:
    """Assert the overview answers ``reader`` with ``status`` and nothing about the rounds."""
    _assert_silent(await reader.request("GET", overview_path(task_id)), status)


async def _job_count(db: AsyncSession) -> int:
    await db.commit()
    return await db.scalar(select(func.count()).select_from(Submission)) or 0


def _assert_silent(response: httpx.Response, status: int) -> None:
    """Assert a refusal with ``status`` that says nothing about any computation."""
    assert response.status_code == status, response.text
    assert response.json()["data"] is None
    for text in FORBIDDEN_TEXT:
        assert text not in response.text
    assert _names_iaa(_field_paths(response.json())) == []


async def _computed(
    worker: LabelSuiteCelery,
    db: AsyncSession,
    owner: tuple[uuid.UUID, uuid.UUID],
    selector: IaaCalculatorSelector,
) -> RoundCase:
    """Write an ended round of the task and compute its job with ``selector``."""
    case = await add_round(db, *owner)
    await _compute(worker, db, case, selector)
    return case


async def _compute(
    worker: LabelSuiteCelery, db: AsyncSession, case: RoundCase, selector: IaaCalculatorSelector
) -> uuid.UUID:
    """Compute one ended round and return its job.

    A refusal ends the job as the Celery task does: the failure is recorded with the reason.
    """
    job_id = await add_job(db, case)
    with worker_session(worker) as session:
        service = IaaComputationService(session, selector)
        try:
            service.run(job_id, str(job_id))
        except PermanentIaaError as error:
            service.fail(job_id, error.reason)
    return job_id


async def test_a_leader_and_a_reviewer_see_the_result_and_not_how_it_was_computed(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """Scenario: 專案負責人與審核員看得到結果而看不到計算的細節."""
    selectors = [
        scripted_selector(ScriptedCalculator([value(0.8231)]), "single_label"),
        scripted_selector(ScriptedCalculator([value(1.0)]), "single_label", stand_in_enabled=True),
        scripted_selector(
            ScriptedCalculator([PermanentIaaError("unsupported_shape")]), "single_label"
        ),
    ]
    task_id, membership_id = await add_iaa_task(account_db)
    forbidden = [str(membership_id)]
    for selector in selectors:
        row = await add_trial_round(account_db, task_id, ended=True)
        case = RoundCase(task_id, row.round_id, row.run_id, membership_id)
        forbidden.append(str(await _compute(worker, account_db, case, selector)))
    leader = await sign_in(client, account_db, "l@example.com", Role(task_id, "project_leader"))
    both = await sign_in(
        client,
        account_db,
        "both@example.com",
        Role(task_id, "annotator"),
        Role(task_id, "reviewer"),
    )

    for reader in (leader, both):
        response = await reader.request("GET", overview_path(task_id))
        assert response.status_code == 200, response.text
        rounds = response.json()["data"]["rounds"]
        assert [r["iaaStatus"] for r in rounds] == ["computed", "uncomputable", "failed"]
        agreements = [r["agreement"] for r in rounds]
        assert [a and a["outputs"][0]["value"] for a in agreements] == [0.8231, None, None]
        assert agreements[1] is not None
        assert agreements[2] is None
        for text in (*COMPUTATION_DETAILS, *forbidden):
            assert text not in response.text


def _document_names(document: dict[str, Any]) -> list[str]:
    """Return every path, operationId, parameter, schema and property name."""
    names = [*document["paths"], *document["components"]["schemas"]]

    def walk(node: Any) -> None:
        if isinstance(node, list):
            for child in node:
                walk(child)
        if not isinstance(node, dict):
            return
        if isinstance(node.get("operationId"), str):
            names.append(node["operationId"])
        for parameter in node.get("parameters", []):
            names.append(parameter["name"])
        if isinstance(node.get("properties"), dict):
            names.extend(node["properties"])
        for child in node.values():
            walk(child)

    walk(document["paths"])
    walk(document["components"])
    return names


def test_the_exported_document_names_the_status_of_a_round_and_the_retry_only(
    tmp_path: Path,
) -> None:
    """Scenario: 介面描述裡含 iaa 的名稱只有計算狀態與重試."""
    output = tmp_path / "openapi.json"
    assert main(["--output", str(output)]) == 0
    exported: dict[str, Any] = json.loads(output.read_text(encoding="utf-8"))

    names = _document_names(exported)

    assert {"/api/v1/tasks", "listTasks", "taskId", "TaskDetailData"} <= set(names)
    assert sorted(_names_iaa(names)) == sorted(IAA_NAMES)
    assert "iaaStatus" in exported["components"]["schemas"]["TaskTrialRoundData"]["properties"]


def test_both_searches_find_an_iaa_status() -> None:
    body = {"data": {"items": [{"id": "1", "status": "waiting_iaa_confirmation"}]}}
    assert _names_iaa(list(_field_paths(body))) == []
    body["data"]["items"][0]["iaaStatus"] = "done"
    assert _names_iaa(list(_field_paths(body))) == [".data.items[].iaaStatus"]

    schema: dict[str, Any] = {
        "type": "object",
        "properties": {"status": {"enum": ["waiting_iaa_confirmation"]}},
    }
    document: dict[str, Any] = {"paths": {}, "components": {"schemas": {"TaskRow": schema}}}
    assert _names_iaa(_document_names(document)) == []
    schema["properties"]["iaaStatus"] = {"type": "string"}
    assert _names_iaa(_document_names(document)) == ["iaaStatus"]
    document["paths"]["/api/v1/x"] = {
        "get": {"operationId": "getIaaResult", "parameters": [{"name": "iaaRound", "in": "query"}]}
    }
    assert set(_names_iaa(_document_names(document))) == {"iaaStatus", "getIaaResult", "iaaRound"}
