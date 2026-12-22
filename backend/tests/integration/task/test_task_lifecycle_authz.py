"""Who may return a task to draft, complete it or retry its computation, and which requests
are read (spec task-lifecycle "三個動作只給專案負責人", "三個動作的請求形狀"; security-agent-rules
S3; api-contract §共用契約).

Signing in, the role in the task, the "view the task's details" cell and leading the task are
decided in that order and before the request is read, so a refused caller learns nothing
about the request, the status or the conditions. Real login, real ``require_permission`` and
the real matrix. No refusal writes anything.
"""

import json
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import Submission, TaskRunCycle
from app.modules.task.schemas import TASK_SETTINGS_REQUEST_MAX_BYTES
from app.modules.task.statuses import TaskStatus
from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.closing import add_running_task, exclude
from tests.support.lifecycle import (
    ACTIONS,
    RETRY,
    closure,
    closure_path,
    retry_path,
    send_closure,
    send_retry,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in, stored_task
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

NAME = "Lifecycle task"
VIEW = "task.detail.view"
REASON = "CANARY-reason"


async def _task(
    db: AsyncSession,
    *,
    status: TaskStatus = "waiting_iaa_confirmation",
    iaa_status: str = "failed",
) -> uuid.UUID:
    """Write a task in its first cycle whose only round has ended."""
    created_by = await add_creator(db)
    task = await add_task(db, created_by=created_by, name=NAME, status=status)
    await add_trial_round(db, task.id, ended=True, iaa_status=iaa_status)
    return task.id


async def _state(db: AsyncSession, task_id: uuid.UUID) -> tuple[Any, ...]:
    """Return what a refusal must leave alone: the task, its cycle and every job."""
    task = await stored_task(db, task_id)
    cycles = await db.execute(
        select(TaskRunCycle.closed_at, TaskRunCycle.close_reason, TaskRunCycle.rejection_reason)
        .where(TaskRunCycle.task_id == task_id)
        .order_by(TaskRunCycle.cycle_no)
    )
    jobs = await db.scalar(select(func.count()).select_from(Submission))
    return (
        task.status,
        task.updated_at,
        task.current_run_cycle_id,
        tuple(tuple(row) for row in cycles),
        jobs,
    )


def _refusal(response: httpx.Response, status: int, code: str) -> dict[str, Any]:
    """Assert a refusal that says nothing about the task; return what two may share."""
    body = assert_status(response, status, code)
    assert body["errors"] is None
    assert NAME not in response.text
    return {key: value for key, value in body.items() if key not in {"traceId", "timestamp"}}


async def test_a_reviewer_may_not_act(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 審核員執行三個動作被拒."""
    task_id = await _task(account_db)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))
    both = await sign_in(
        client,
        account_db,
        "b@example.com",
        Role(task_id, "reviewer"),
        Role(task_id, "annotator"),
    )
    before = await _state(account_db, task_id)

    for caller in (reviewer, both):
        for send in ACTIONS.values():
            _refusal(await send(caller, task_id), 403, "PERMISSION_DENIED")

    assert await _state(account_db, task_id) == before


async def test_an_annotator_may_not_act_and_cannot_tell_the_state(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 標記員執行三個動作被拒."""
    finished = await add_running_task(client, account_db, kind="official_run", unassigned=1)
    await exclude(account_db, finished, 0)
    unfinished = await add_running_task(
        client, account_db, kind="official_run", unassigned=1, iaa_status="failed"
    )
    ready, blocked = finished.id, unfinished.id
    annotator = await sign_in(
        client,
        account_db,
        "n@example.com",
        Role(ready, "annotator"),
        Role(blocked, "annotator"),
    )
    before = [await _state(account_db, task_id) for task_id in (ready, blocked)]

    refusals = []
    for cell in (False, True):
        await set_task_cell(matrix_db, "annotator", VIEW, cell)
        for task_id in (ready, blocked):
            for send in ACTIONS.values():
                refusals.append(_refusal(await send(annotator, task_id), 403, "PERMISSION_DENIED"))

    assert all(refusal == refusals[0] for refusal in refusals)
    assert [await _state(account_db, task_id) for task_id in (ready, blocked)] == before


async def test_a_caller_without_an_effective_role_gets_one_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 沒有生效角色的人得到找不到."""
    task_id = await _task(account_db)
    creator = (await stored_task(account_db, task_id)).created_by_user_id
    archived = (await add_task(account_db, created_by=creator, archived_by=creator)).id
    leader = await sign_in(
        client,
        account_db,
        "a@example.com",
        Role(task_id, "project_leader"),
        Role(archived, "project_leader"),
    )
    callers = [
        await sign_in(client, account_db, "o@example.com"),
        await sign_in(client, account_db, "admin@example.com", system_role="super_admin"),
        await sign_in(
            client, account_db, "d@example.com", Role(task_id, "project_leader", "disabled")
        ),
        await sign_in(
            client, account_db, "x@example.com", Role(task_id, "project_leader", "removed")
        ),
    ]
    before = await _state(account_db, task_id)

    refusals = []
    for send in ACTIONS.values():
        for caller in callers:
            refusals.append(_refusal(await send(caller, task_id), 404, "NOT_FOUND"))
        for missing in (uuid.uuid4(), archived, "not-a-uuid"):
            refusals.append(_refusal(await send(leader, missing), 404, "NOT_FOUND"))

    assert all(refusal == refusals[0] for refusal in refusals)
    assert await _state(account_db, task_id) == before


async def test_a_caller_must_sign_in_and_carry_the_csrf_token(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 沒有登入或沒有 CSRF 憑證."""
    task_id = await _task(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(task_id, "project_leader"))
    before = await _state(account_db, task_id)

    for send in ACTIONS.values():
        _refusal(await send(Browser(client), task_id), 401, "AUTH_REQUIRED")
        _refusal(await send(leader, task_id, csrf=False), 403, "CSRF_FAILED")

    assert await _state(account_db, task_id) == before


async def test_a_refused_caller_learns_nothing_about_the_request(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 被拒絕的人看不到內容的檢查結果."""
    task_id = await _task(account_db)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))

    closing = await send_closure(reviewer, task_id, closure("archived", reason="測" * 501))
    retrying = await send_retry(reviewer, task_id, {"cycleNo": "one"})

    for response in (closing, retrying):
        _refusal(response, 403, "PERMISSION_DENIED")


@pytest.mark.parametrize(
    ("changes", "field", "code"),
    [
        pytest.param({"kind": "archived"}, "kind", "literal_error", id="unknown kind"),
        pytest.param({"reason": None}, "reason", "string_type", id="reason is null"),
        pytest.param({"cycleNo": ...}, "cycleNo", "missing", id="without cycleNo"),
        pytest.param({"roundNo": None}, "roundNo", "int_type", id="roundNo is null"),
        pytest.param({"force": True}, "", "extra_forbidden", id="extra field"),
        pytest.param({"kind": ...}, "kind", "missing", id="without kind"),
        pytest.param({"reason": ...}, "reason", "missing", id="without reason"),
        pytest.param({"cycleNo": "1"}, "cycleNo", "int_type", id="cycleNo as text"),
        pytest.param({"roundNo": True}, "roundNo", "int_type", id="roundNo as boolean"),
    ],
)
async def test_a_closure_of_the_wrong_shape_is_refused(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    changes: dict[str, Any],
    field: str,
    code: str,
) -> None:
    """Scenario: 請求的形狀不對. ``...`` leaves the field out."""
    task_id = await _task(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(task_id, "project_leader"))
    before = await _state(account_db, task_id)
    body = {k: v for k, v in {**closure(reason=REASON), **changes}.items() if v is not ...}

    response = await send_closure(leader, task_id, body)

    errors = assert_status(response, 422, "VALIDATION_FAILED")["errors"]
    assert [(e["location"], e["field"], e["code"]) for e in errors] == [("body", field, code)]
    assert REASON not in response.text
    assert await _state(account_db, task_id) == before


@pytest.mark.parametrize(
    ("body", "field", "code"),
    [
        ({"roundNo": 1}, "cycleNo", "missing"),
        ({"cycleNo": 1}, "roundNo", "missing"),
        ({**RETRY, "roundNo": None}, "roundNo", "int_type"),
        ({**RETRY, "cycleNo": "1"}, "cycleNo", "int_type"),
        ({**RETRY, "reason": ""}, "", "extra_forbidden"),
    ],
)
async def test_a_retry_of_the_wrong_shape_is_refused(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    body: dict[str, Any],
    field: str,
    code: str,
) -> None:
    task_id = await _task(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(task_id, "project_leader"))

    response = await send_retry(leader, task_id, body)

    errors = assert_status(response, 422, "VALIDATION_FAILED")["errors"]
    assert [(e["location"], e["field"], e["code"]) for e in errors] == [("body", field, code)]


async def test_a_request_over_the_limit_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 請求的形狀不對 (the size)."""
    task_id = await _task(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(task_id, "project_leader"))
    before = await _state(account_db, task_id)

    for path, body in ((closure_path(task_id), closure()), (retry_path(task_id), dict(RETRY))):
        response = await leader.request(
            "POST",
            path,
            csrf=True,
            content=json.dumps(body).ljust(TASK_SETTINGS_REQUEST_MAX_BYTES + 1).encode(),
            headers={"Content-Type": "application/json"},
        )
        assert_status(response, 413, "TASK_SETTINGS_REQUEST_TOO_LARGE")

    assert await _state(account_db, task_id) == before
