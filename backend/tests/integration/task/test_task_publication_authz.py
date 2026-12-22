"""Who ``createTaskPublication`` lets in and which requests it reads (spec task-publication
"只有專案負責人能發布", "發布的請求與成功的回應"; security-agent-rules S3; api-contract
§createTaskPublication).

Signing in, the role in the task, the "view the task's details" cell and being its project
leader are decided in that order and before the request is read, so a caller who may not
publish learns nothing about what was sent. Real login, real ``require_permission`` and the
real matrix. No refusal writes anything.
"""

import json
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.schemas import TASK_SETTINGS_REQUEST_MAX_BYTES
from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.publications import (
    FIRST_ROUND,
    NOTHING,
    left_behind,
    publication_path,
    send_publication,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in, stored_task

pytestmark = pytest.mark.integration

NAME = "Publication task"
VIEW = "task.detail.view"


async def _draft(db: AsyncSession) -> uuid.UUID:
    return (await add_task(db, created_by=await add_creator(db), name=NAME)).id


async def _assert_untouched(db: AsyncSession, task_id: uuid.UUID, before: Any) -> None:
    """Assert the task is as it was and no publication row exists."""
    task = await stored_task(db, task_id)
    assert (task.status, task.updated_at, task.current_run_cycle_id) == before
    assert await left_behind(db) == NOTHING


async def _state(db: AsyncSession, task_id: uuid.UUID) -> tuple[Any, ...]:
    task = await stored_task(db, task_id)
    return (task.status, task.updated_at, task.current_run_cycle_id)


def _comparable(response: httpx.Response) -> dict[str, Any]:
    body: dict[str, Any] = response.json()
    return {key: value for key, value in body.items() if key not in {"traceId", "timestamp"}}


async def test_a_reviewer_and_an_annotator_may_not_publish(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 審核員與標記員發布被拒."""
    task_id = await _draft(account_db)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))
    annotator = await sign_in(client, account_db, "n@example.com", Role(task_id, "annotator"))
    both = await sign_in(
        client,
        account_db,
        "b@example.com",
        Role(task_id, "reviewer"),
        Role(task_id, "annotator"),
    )
    before = await _state(account_db, task_id)

    responses = [await send_publication(caller, task_id) for caller in (reviewer, annotator, both)]
    await set_task_cell(matrix_db, "annotator", VIEW, True)
    responses.append(await send_publication(annotator, task_id))

    for response in responses:
        body = assert_status(response, 403, "PERMISSION_DENIED")
        assert body["errors"] is None
        assert NAME not in response.text
        assert _comparable(response) == _comparable(responses[0])
    await _assert_untouched(account_db, task_id, before)


async def test_a_caller_without_an_effective_role_gets_one_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 沒有生效角色的人發布得到找不到."""
    task_id = await _draft(account_db)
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

    responses = [await send_publication(caller, task_id) for caller in callers]
    for missing in (uuid.uuid4(), archived, "not-a-uuid"):
        responses.append(await send_publication(leader, missing))

    for response in responses:
        assert_status(response, 404, "NOT_FOUND")
        assert _comparable(response) == _comparable(responses[0])
    await _assert_untouched(account_db, task_id, before)


async def test_a_caller_must_sign_in_and_carry_the_csrf_token(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 沒有登入時發布."""
    task_id = await _draft(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(task_id, "project_leader"))
    before = await _state(account_db, task_id)

    signed_out = await send_publication(Browser(client), task_id)
    without_token = await send_publication(leader, task_id, csrf=False)

    assert_status(signed_out, 401, "AUTH_REQUIRED")
    assert_status(without_token, 403, "CSRF_FAILED")
    await _assert_untouched(account_db, task_id, before)


async def test_a_refused_caller_learns_nothing_about_the_request(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 被拒絕的人看不到內容的檢查結果."""
    task_id = await _draft(account_db)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task_id, "reviewer"))
    notes = {
        "priorRoundFindings": "測" * 10_001,
        "guidelineChangeSummary": None,
        "noChangeReason": None,
    }

    response = await reviewer.request(
        "POST",
        publication_path(task_id),
        csrf=True,
        json={"kind": "pilot", "cycleNo": 1, "latestRoundNo": 1, "revisionNotes": notes},
    )

    assert assert_status(response, 403, "PERMISSION_DENIED")["errors"] is None
    assert await left_behind(account_db) == NOTHING


async def test_a_request_of_the_wrong_shape_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 請求的形狀不對."""
    task_id = await _draft(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(task_id, "project_leader"))
    before = await _state(account_db, task_id)
    path = publication_path(task_id)

    without_key = await leader.request("POST", path, csrf=True, json=dict(FIRST_ROUND))
    malformed_key = await send_publication(leader, task_id, key="not-a-uuid")
    unknown_kind = await send_publication(leader, task_id, {**FIRST_ROUND, "kind": "pilot"})
    without_round = await send_publication(
        leader, task_id, {"kind": "dry_run", "cycleNo": None, "revisionNotes": None}
    )
    without_cycle = await send_publication(
        leader, task_id, {"kind": "dry_run", "latestRoundNo": None, "revisionNotes": None}
    )
    extra = await send_publication(leader, task_id, {**FIRST_ROUND, "extra": "CANARY-note"})
    too_large = await leader.request(
        "POST",
        path,
        csrf=True,
        content=json.dumps(FIRST_ROUND).ljust(TASK_SETTINGS_REQUEST_MAX_BYTES + 1).encode(),
        headers={"Content-Type": "application/json", "Idempotency-Key": str(uuid.uuid4())},
    )

    expected = [
        (without_key, "header", "Idempotency-Key", "missing"),
        (malformed_key, "header", "Idempotency-Key", "uuid_parsing"),
        (unknown_kind, "body", "kind", "literal_error"),
        (without_round, "body", "latestRoundNo", "missing"),
        (without_cycle, "body", "cycleNo", "missing"),
        (extra, "body", "", "extra_forbidden"),
    ]
    for response, location, field, code in expected:
        errors = assert_status(response, 422, "VALIDATION_FAILED")["errors"]
        assert [(e["location"], e["field"], e["code"]) for e in errors] == [(location, field, code)]
        assert "CANARY-note" not in response.text
    assert_status(too_large, 413, "TASK_SETTINGS_REQUEST_TOO_LARGE")
    await _assert_untouched(account_db, task_id, before)


@pytest.mark.parametrize(
    ("body", "field"),
    [
        pytest.param({"cycleNo": "1"}, "cycleNo", id="cycle as text"),
        pytest.param({"latestRoundNo": "1"}, "latestRoundNo", id="round as text"),
        pytest.param({"latestRoundNo": True}, "latestRoundNo", id="round as boolean"),
        pytest.param({"revisionNotes": "CANARY-note"}, "revisionNotes", id="notes as text"),
        pytest.param(
            {"revisionNotes": {"priorRoundFindings": "CANARY-note", "noChangeReason": None}},
            "revisionNotes.guidelineChangeSummary",
            id="notes without a field",
        ),
    ],
)
async def test_every_field_is_read_strictly_and_never_echoed(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    body: dict[str, Any],
    field: str,
) -> None:
    task_id = await _draft(account_db)
    leader = await sign_in(client, account_db, "a@example.com", Role(task_id, "project_leader"))

    response = await send_publication(leader, task_id, {**FIRST_ROUND, **body})

    errors = assert_status(response, 422, "VALIDATION_FAILED")["errors"]
    assert [error["field"] for error in errors] == [field]
    assert "CANARY-note" not in response.text
    assert await left_behind(account_db) == NOTHING
