"""Who the reviewer's workspace lets in, and in which order (spec review-workspace-access
"只有審核員的身分進得來"; api-contract §授權順序).

Every refusal goes through the real route, login, memberships and matrix. What a reviewer who is
in gets is in the other ``test_review_*`` files.
"""

import json
import uuid
from collections.abc import AsyncIterator, Sequence
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import AnnotationHistoryEvent, Task
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.schemas.review_workspace import REVIEW_DRAFT_REQUEST_MAX_BYTES
from tests.factories.tasks import add_task
from tests.support.annotation_list import set_task
from tests.support.annotation_workspace import PARTS, part_path
from tests.support.browser import Browser
from tests.support.leak_scan import sent_statements
from tests.support.review_workspace import (
    DRAFT,
    FILE,
    OPERATIONS,
    SUBMISSION,
    UNIT,
    UNITS,
    call,
    decision,
    draft_body,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

each_operation = pytest.mark.parametrize("operation", OPERATIONS)

NAME = "CANARY-TASK-NAME"


def _shut(operation: str) -> tuple[str, ...]:
    """Return the acting roles for which an operation does not exist, asked nothing further.

    A project leader reads the files of the instructions beside an exception, and nothing else here.
    """
    return ("annotator", "owner") if operation == FILE else ("annotator", "project_leader", "owner")


async def _task(db: AsyncSession, creator: uuid.UUID, *, published: bool = True) -> Task:
    task = await add_task(db, created_by=creator, name=NAME, status="dry_run_in_progress")
    if published:
        await add_trial_round(db, task.id)
    return task


def _refusal(response: httpx.Response, status: int, code: str) -> tuple[Any, list[str]]:
    """Assert a refusal that names nothing; return what two of them have to have in common."""
    body = assert_status(response, status, code)
    assert body["data"] is None
    assert "CANARY" not in response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" in response.headers["Vary"]
    # Which request it was and when it was answered: neither says anything about the task.
    del body["traceId"], body["timestamp"]
    return body, sorted(response.headers)


def _all_alike(told: Sequence[tuple[Any, list[str]]]) -> bool:
    return all(each == told[0] for each in told)


async def _nothing_is_written(db: AsyncSession) -> bool:
    await db.rollback()
    counts = [
        await db.scalar(select(func.count()).select_from(model))
        for model in (AnnotationReviewDraft, AnnotationHistoryEvent)
    ]
    return counts == [0, 0]


@each_operation
async def test_everybody_who_is_not_a_reviewer_of_the_task_finds_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, operation: str
) -> None:
    """Scenario: 每一種進不來的人."""
    db, creator = account_db, await add_creator(account_db)
    task = await _task(db, creator)
    archived = await _task(db, creator)
    unpublished = await _task(db, creator, published=False)
    reviewer = await sign_in(
        client,
        db,
        "r@example.com",
        Role(archived.id, "reviewer"),
        Role(unpublished.id, "reviewer"),
    )
    await set_task(db, archived.id, archived_at=archived.updated_at, archived_by_user_id=creator)
    people = [
        await sign_in(client, db, "a@example.com", Role(task.id, "annotator")),
        # Of the files he may ask as a project leader, but not as a reviewer.
        await sign_in(client, db, "l@example.com", Role(task.id, "project_leader")),
        await sign_in(client, db, "d@example.com", Role(task.id, "reviewer", "disabled")),
        await sign_in(client, db, "g@example.com", Role(task.id, "reviewer", "removed")),
        await sign_in(client, db, "n@example.com"),
        await sign_in(client, db, "s@example.com", system_role="super_admin"),
        reviewer,
    ]

    told = [_refusal(await call(each, task.id, operation), 404, "NOT_FOUND") for each in people] + [
        _refusal(await call(reviewer, task_id, operation), 404, "NOT_FOUND")
        for task_id in (uuid.uuid4(), archived.id, unpublished.id, "CANARY-no-task")
    ]
    nobody = [
        _refusal(await call(Browser(client), task_id, operation), 401, "AUTH_REQUIRED")
        for task_id in (task.id, uuid.uuid4())
    ]

    assert _all_alike(told)
    assert _all_alike(nobody)
    assert await _nothing_is_written(db)


@each_operation
async def test_only_the_acting_role_of_the_path_counts(
    app: FastAPI,
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    operation: str,
) -> None:
    """Somebody with all three roles gets in as a reviewer alone, by the reviewer's own cell; of the
    files also as a project leader, which the next test looks at."""
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(
        client,
        account_db,
        "all@example.com",
        Role(task.id, "annotator"),
        Role(task.id, "reviewer"),
        Role(task.id, "project_leader"),
    )

    with sent_statements(app.state.engine.sync_engine) as sent:
        told = [
            _refusal(await call(caller, task.id, operation, role=role), 404, "NOT_FOUND")
            for role in _shut(operation)
        ]
    await set_task_cell(matrix_db, "annotator", "annotation.annotate", allowed=False)
    still_in = await call(caller, task.id, operation, runType="final")
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    refused = await call(caller, task.id, operation, runType="final")

    assert _all_alike(told)
    assert not [statement for statement in sent if "admin_role_permission" in statement]
    assert_status(still_in, 422, "VALIDATION_FAILED")
    _refusal(refused, 403, "PERMISSION_DENIED")
    assert await _nothing_is_written(account_db)


async def test_a_project_leader_gets_to_the_files_by_his_own_cell(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """He passes the grant, which a wrong stage shows, whatever a reviewer may do; without his own
    cell he is forbidden, and a task he does not lead or that was never published is not found."""
    db, creator = account_db, await add_creator(account_db)
    task, unpublished = await _task(db, creator), await _task(db, creator, published=False)
    other = await _task(db, creator)
    caller = await sign_in(
        client,
        db,
        "l@example.com",
        Role(task.id, "project_leader"),
        Role(unpublished.id, "project_leader"),
        Role(other.id, "reviewer"),
    )

    async def ask(task_id: uuid.UUID, **how: Any) -> httpx.Response:
        return await call(caller, task_id, FILE, role="project_leader", **how)

    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    assert_status(await ask(task.id, runType="final"), 422, "VALIDATION_FAILED")
    # Beyond the grant there is only a file that does not exist.
    _refusal(await ask(task.id), 404, "NOT_FOUND")
    for task_id in (unpublished.id, other.id):
        _refusal(await ask(task_id, runType="final"), 404, "NOT_FOUND")
    await set_task_cell(matrix_db, "project_leader", "task.detail.view", allowed=False)
    _refusal(await ask(task.id), 403, "PERMISSION_DENIED")
    assert await _nothing_is_written(db)


@each_operation
async def test_a_role_that_is_switched_off_is_forbidden_but_only_where_it_can_see(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, operation: str
) -> None:
    creator = await add_creator(account_db)
    published = await _task(account_db, creator)
    unpublished = await _task(account_db, creator, published=False)
    caller = await sign_in(
        client,
        account_db,
        "r@example.com",
        Role(published.id, "reviewer"),
        Role(unpublished.id, "reviewer"),
    )
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)

    _refusal(await call(caller, published.id, operation), 403, "PERMISSION_DENIED")
    _refusal(await call(caller, unpublished.id, operation), 404, "NOT_FOUND")


@pytest.mark.parametrize("part", PARTS)
async def test_the_pages_of_an_annotator_stay_closed_to_a_reviewer(
    client: httpx.AsyncClient, account_db: AsyncSession, part: str
) -> None:
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))

    for role in ("annotator", "reviewer"):
        response = await caller.request(
            "GET", part_path(task.id, part, role), params={"runType": "dry_run"}
        )
        assert_status(response, 404, "NOT_FOUND")


@pytest.mark.parametrize(
    ("operation", "params", "field"),
    [
        *((each, {"runType": None}, "runType") for each in OPERATIONS),
        *((each, {"runType": "final"}, "runType") for each in OPERATIONS),
        (UNITS, {"limit": 0}, "limit"),
        (UNITS, {"limit": 101}, "limit"),
        (UNITS, {"offset": -1}, "offset"),
    ],
)
async def test_a_wrong_shape_comes_after_the_task(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    operation: str,
    params: dict[str, Any],
    field: str,
) -> None:
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))
    outsider = await sign_in(client, account_db, "o@example.com")

    wrong = await call(caller, task.id, operation, **params)
    unseen = await call(outsider, task.id, operation, **params)

    body = assert_status(wrong, 422, "VALIDATION_FAILED")
    assert [error["field"] for error in body["errors"]] == [field]
    _refusal(unseen, 404, "NOT_FOUND")


@pytest.mark.parametrize(
    ("operation", "path"),
    [
        (UNIT, {"unit": "CANARY-no-unit"}),
        (DRAFT, {"unit": "CANARY-no-unit"}),
        (SUBMISSION, {"unit": "CANARY-no-unit"}),
        (FILE, {"group": "owner"}),
        (FILE, {"index": "CANARY"}),
        (FILE, {"index": "-1"}),
        (FILE, {"index": "9" * 40}),
        (FILE, {"guidelineId": "CANARY"}),
    ],
)
async def test_an_identifier_of_the_wrong_form_is_never_a_422(
    client: httpx.AsyncClient, account_db: AsyncSession, operation: str, path: dict[str, str]
) -> None:
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))

    response = await call(caller, task.id, operation, **path)

    _refusal(response, 404, "NOT_FOUND")


def _changed(**changes: Any) -> bytes:
    return json.dumps(draft_body([decision() | changes])).encode()


@pytest.mark.parametrize(
    ("content", "field"),
    [
        pytest.param(b"{", None, id="no JSON"),
        pytest.param(b"[]", None, id="no object"),
        pytest.param(json.dumps(draft_body() | {"more": 1}).encode(), None, id="one more"),
        pytest.param(b'{"decisions": []}', "revision", id="no revision"),
        pytest.param(
            json.dumps(draft_body(revision="CANARY" * 22)).encode(), "revision", id="too long"
        ),
        pytest.param(_changed(more=1), None, id="one more in a decision"),
        pytest.param(_changed(decision="CANARY"), "decisions.0.decision", id="another decision"),
        pytest.param(_changed(decision=None), "decisions.0.decision", id="none"),
        pytest.param(_changed(reason=None), "decisions.0.reason", id="no reason"),
        pytest.param(_changed(reason="CANARY"), "decisions.0", id="accepted with a reason"),
        pytest.param(
            _changed(decision="modify", reason="\N{GRINNING FACE}" * 501),
            "decisions.0.reason",
            id="501 characters",
        ),
        pytest.param(
            _changed(decision="modify", reason="CANARY\x00"), "decisions.0.reason", id="NUL"
        ),
        pytest.param(_changed(decision="modify", reason="\ud800"), None, id="half a pair"),
        pytest.param(_changed(edited=1), "decisions.0.edited", id="no boolean"),
        pytest.param(_changed(answerMark="A" * 64), "decisions.0.answerMark", id="upper case"),
        pytest.param(_changed(answerMark="a" * 63), "decisions.0.answerMark", id="short"),
        pytest.param(_changed(answerMark="a" * 64 + "\n"), "decisions.0.answerMark", id="a line"),
    ],
)
async def test_what_cannot_be_read_is_422_and_repeats_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, content: bytes, field: str | None
) -> None:
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))

    response = await call(caller, task.id, DRAFT, content=content)

    body = assert_status(response, 422, "VALIDATION_FAILED")
    if field is not None:
        assert [error["field"] for error in body["errors"]] == [field]
    assert "CANARY" not in response.text
    assert await _nothing_is_written(account_db)


def _padded(size: int) -> bytes:
    content = json.dumps(draft_body([decision()])).encode()
    return content + b" " * (size - len(content))


async def _in_pieces(content: bytes) -> AsyncIterator[bytes]:
    """Yield the content without saying how long it is."""
    for start in range(0, len(content), 1 << 16):
        yield content[start : start + (1 << 16)]


async def test_the_body_is_read_after_the_grant_and_up_to_its_limit(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))
    outsider = await sign_in(client, account_db, "o@example.com")
    assert REVIEW_DRAFT_REQUEST_MAX_BYTES == 256 * 1024
    over = _padded(REVIEW_DRAFT_REQUEST_MAX_BYTES + 1)

    exact = await call(caller, task.id, DRAFT, content=_padded(REVIEW_DRAFT_REQUEST_MAX_BYTES))
    declared = await call(caller, task.id, DRAFT, content=over)
    unsaid = await call(caller, task.id, DRAFT, content=_in_pieces(over))
    unseen = await call(outsider, task.id, DRAFT, content=over)
    forged = await call(caller, task.id, DRAFT, content=over, csrf=False)
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    closed = await call(caller, task.id, DRAFT, content=over)

    assert_status(exact, 404, "NOT_FOUND")
    for refused in (declared, unsaid):
        _refusal(refused, 413, "ANNOTATION_REQUEST_TOO_LARGE")
    _refusal(unseen, 404, "NOT_FOUND")
    assert_status(forged, 403, "CSRF_FAILED")
    _refusal(closed, 403, "PERMISSION_DENIED")
    assert await _nothing_is_written(account_db)
