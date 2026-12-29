"""Who the reviewer's list lets in, and what it takes (api-contract §授權順序).

Covers "審核員的清單只給審核員，而且不說的都不在" of the spec review-unit-list.

Every refusal goes through the real route, login, memberships and matrix.
"""

import uuid
from collections.abc import Sequence
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import Task
from tests.factories.tasks import add_task
from tests.support.annotation_list import exclude_slot, ok_data, set_task
from tests.support.browser import Browser
from tests.support.review_list import ITEM, OPERATIONS, UNITS, ZONE, another, ask, own_floor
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
    """Scenario: 每一種身分讀審核員的清單."""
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
        _refusal(await ask(people[-1], other.id, operation, role=role), 404, "NOT_FOUND")
        for role in ("annotator", "project_leader", "CANARY")
    ]
    nobody = await ask(Browser(client), task.id, operation)
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    closed = await ask(people[-1], other.id, operation, runType="final")

    assert _all_alike(hidden)
    _refusal(nobody, 401, "AUTH_REQUIRED")
    _refusal(closed, 403, "PERMISSION_DENIED")


WRONG: tuple[tuple[str, dict[str, Any], str], ...] = (
    *((each, {"runType": None}, "runType") for each in OPERATIONS),
    *((each, {"runType": "final"}, "runType") for each in OPERATIONS),
    (UNITS, {"state": "CANARY"}, "state"),
    (UNITS, {"state": "submitted"}, "state"),
    (UNITS, {"limit": 0}, "limit"),
    (UNITS, {"limit": 101}, "limit"),
    (UNITS, {"offset": -1}, "offset"),
    (UNITS, {"search": "CANARY" + "x" * 195, "timeZone": ZONE}, "search"),
    (UNITS, {"search": "CANARY"}, "timeZone"),
    (UNITS, {"search": "CANARY", "timeZone": "Mars/CANARY"}, "timeZone"),
    (UNITS, {"search": "CANARY", "timeZone": "C" * 65}, "timeZone"),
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


async def test_an_empty_page_and_its_headers(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Blanks are no search and need no time zone; a parameter nobody knows is not looked at."""
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))

    response = await ask(caller, task.id, search="  \t ", reviewer="CANARY", locale="zh-TW")

    assert response.headers["Cache-Control"] == "private, no-store"
    assert response.headers["Content-Language"] == "en"
    assert "Accept-Language" in response.headers["Vary"]
    page = ok_data(response)
    assert (page["items"], page["total"], page["unitCount"]) == ([], 0, 0)
    assert (page["limit"], page["offset"]) == (20, 0)


@pytest.mark.parametrize("item", ["CANARY-no-item", uuid.UUID(int=1478), "9" * 40])
async def test_an_item_of_any_form_that_is_not_there_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, item: object
) -> None:
    task = await _task(account_db, await add_creator(account_db))
    caller = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))

    _refusal(await ask(caller, task.id, ITEM, item=item), 404, "NOT_FOUND")


async def test_only_an_item_he_has_a_unit_of_is_there(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """補讀別人的樣本找不到: whatever is wrong with it, it is the same not found."""
    jia = await own_floor(client, account_db, "single_label", slots=5)
    floor, task_id = jia.floor, jia.floor.ready.id
    mine, theirs, nobodys, untouched, gone = floor.slots
    await another(floor, mine, "a", jia.member)
    await another(floor, theirs, "b", floor.reviewers[1])
    await another(floor, nobodys, "c", None)
    excluded, _ = await another(floor, gone, "d", jia.member)
    await exclude_slot(account_db, excluded)
    items = [await floor.item_of(slot) for slot in (theirs, nobodys, untouched, gone)]

    found = await ask(jia.browser, task_id, ITEM, item=await floor.item_of(mine))
    refused = [
        _refusal(await ask(jia.browser, task_id, ITEM, item=item), 404, "NOT_FOUND")
        for item in (*items, uuid.uuid4(), "CANARY-no-item")
    ]
    elsewhere = await ask(
        jia.browser, task_id, ITEM, item=await floor.item_of(mine), runType="official_run"
    )

    assert found.status_code == 200
    assert _all_alike([*refused, _refusal(elsewhere, 404, "NOT_FOUND")])
