"""Who the reads of a whole task's reviews let in, and what they take (api-contract §共用契約).

Covers "任務層級的數字只給審核員，也不多說" of the spec review-task-summary. Every refusal goes
through the real route, login, memberships and matrix.
"""

import uuid
from collections.abc import Sequence
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import Task
from tests.factories.tasks import add_task
from tests.support.annotation_list import ok_data, set_task
from tests.support.browser import Browser
from tests.support.review_summary import NEXT, OPERATIONS, SUMMARY, UNSUBMITTED, ask
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

each_operation = pytest.mark.parametrize("operation", OPERATIONS)


async def _task(db: AsyncSession, creator: uuid.UUID, *, published: bool = True) -> Task:
    status = "dry_run_in_progress"
    task = await add_task(db, created_by=creator, name="CANARY-TASK-NAME", status=status)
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


@each_operation
async def test_only_a_reviewer_of_the_task_gets_in(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, operation: str
) -> None:
    """Scenario: 每一種身分讀任務摘要."""
    db, creator = account_db, await add_creator(account_db)
    task, other, archived = [await _task(db, creator) for _ in range(3)]
    unpublished = await _task(db, creator, published=False)
    mine = (Role(each.id, "reviewer") for each in (archived, unpublished))
    reviewer = await sign_in(client, db, "r@example.com", *mine)
    await set_task(db, archived.id, archived_at=archived.updated_at, archived_by_user_id=creator)
    people = [
        await sign_in(client, db, "a@example.com", Role(task.id, "annotator")),
        await sign_in(client, db, "l@example.com", Role(task.id, "project_leader")),
        await sign_in(client, db, "s@example.com", system_role="super_admin"),
        await sign_in(client, db, "g@example.com", Role(task.id, "reviewer", "removed")),
        await sign_in(client, db, "o@example.com", Role(other.id, "reviewer")),
    ]

    hidden = [_refusal(await ask(each, task.id, operation), 404, "NOT_FOUND") for each in people]
    hidden += [
        _refusal(await ask(reviewer, task_id, operation), 404, "NOT_FOUND")
        for task_id in (uuid.uuid4(), archived.id, unpublished.id, "CANARY-no-task")
    ]
    hidden += [
        _refusal(await ask(who, task_id, operation, role=role), 404, "NOT_FOUND")
        for who, task_id, role in (
            (people[0], task.id, "annotator"),
            (people[-1], other.id, "project_leader"),
            (people[-1], other.id, "CANARY"),
        )
    ]
    nobody = await ask(Browser(client), task.id, operation)
    let_in = await ask(people[-1], other.id, operation)
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    closed = await ask(people[-1], other.id, operation, runType="final")

    assert _all_alike(hidden)
    _refusal(nobody, 401, "AUTH_REQUIRED")
    _refusal(closed, 403, "PERMISSION_DENIED")
    assert let_in.status_code == 200


WRONG: tuple[tuple[str, dict[str, Any], str], ...] = (
    *((each, {"runType": None}, "runType") for each in OPERATIONS),
    *((each, {"runType": "CANARY"}, "runType") for each in OPERATIONS),
    (UNSUBMITTED, {"limit": 0}, "limit"),
    (UNSUBMITTED, {"limit": 101}, "limit"),
    (UNSUBMITTED, {"limit": "CANARY"}, "limit"),
    (UNSUBMITTED, {"offset": -1}, "offset"),
)


@pytest.mark.parametrize(("operation", "params", "field"), WRONG)
async def test_a_wrong_shape_comes_after_the_task_and_is_not_repeated(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    operation: str,
    params: dict[str, Any],
    field: str,
) -> None:
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))
    outsider = await sign_in(client, account_db, "o@example.com")

    wrong = await ask(caller, task.id, operation, **params)
    unseen = await ask(outsider, task.id, operation, **params)

    [error] = assert_status(wrong, 422, "VALIDATION_FAILED")["errors"]
    assert (error["location"], error["field"]) == ("query", field)
    assert "CANARY" not in wrong.text
    _refusal(unseen, 404, "NOT_FOUND")


@each_operation
async def test_the_headers_and_a_parameter_nobody_knows(
    client: httpx.AsyncClient, account_db: AsyncSession, operation: str
) -> None:
    """Nothing depends on the language, and nobody can be asked for but the caller himself."""
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))

    plain, asked = [
        await ask(caller, task.id, operation, **more)
        for more in ({}, {"locale": "zh-TW", "reviewerId": "CANARY", "search": "CANARY"})
    ]

    for response in (plain, asked):
        assert response.headers["Cache-Control"] == "private, no-store"
        assert "Accept-Language" not in response.headers.get("Vary", "")
    assert ok_data(asked) == ok_data(plain)
    if operation == UNSUBMITTED:
        assert (ok_data(plain)["limit"], ok_data(plain)["offset"]) == (20, 0)
    if operation == NEXT:
        assert set(ok_data(plain)) == {"reviewerId", "actionable"}
    if operation == SUMMARY:
        assert ok_data(plain)["runType"] == "dry_run"
