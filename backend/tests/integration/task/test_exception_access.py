"""Who is let into the exception pool, in which order, and what a resolution has to look like.

Covers "每一位啟用中的專案負責人都能處置" of the spec exception-pool and the errors of the
final-exceptions api-contract. Every refusal goes through the real route, sign-in, memberships and
matrix.
"""

import json
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models.rulings import AnnotationArbitrationVote
from tests.factories.tasks import add_membership, add_task
from tests.support.annotation_list import exclude_slot, set_task
from tests.support.arbitration import ruled
from tests.support.browser import Browser
from tests.support.exceptions import (
    ITEM,
    ITEMS,
    OPERATIONS,
    RESOLUTION,
    Leader,
    call,
    leader_of,
    resolution_body,
)
from tests.support.history import submit_slot
from tests.support.review_sending import ONE, kept
from tests.support.ruling import Court, court
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

each_operation = pytest.mark.parametrize("operation", OPERATIONS)
LIMIT = 5 * 1024 * 1024
CUSTOM = {"value": {"text": "CANARY"}, "bypassed": False}


async def _task(db: AsyncSession, creator: uuid.UUID, *, published: bool = True) -> Any:
    task = await add_task(db, created_by=creator, name="CANARY", status="dry_run_in_progress")
    if published:
        await add_trial_round(db, task.id)
    return task


async def _leader(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Browser, uuid.UUID]:
    task = await _task(db, await add_creator(db))
    return await sign_in(client, db, "l@example.com", Role(task.id, "project_leader")), task.id


def _refused(response: httpx.Response, status: int, code: str) -> Any:
    """Assert a refusal that names nothing; return what two of them have to have in common."""
    body = assert_status(response, status, code)
    assert body["data"] is None
    assert "CANARY" not in response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    del body["traceId"], body["timestamp"]
    return body


@each_operation
async def test_everybody_who_does_not_lead_the_task_finds_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, operation: str
) -> None:
    """Scenario: 每一種人處置一次, everybody but the last. What else a leader is does not matter."""
    db, creator = account_db, await add_creator(account_db)
    task, archived = await _task(db, creator), await _task(db, creator)
    draft, elsewhere = await _task(db, creator, published=False), await _task(db, creator)
    leader = await sign_in(
        client,
        db,
        "l@example.com",
        *(Role(each.id, "project_leader") for each in (archived, draft, elsewhere)),
        Role(task.id, "reviewer"),
    )
    await set_task(db, archived.id, archived_at=archived.updated_at, archived_by_user_id=creator)
    people = [
        await sign_in(client, db, "a@example.com", Role(task.id, "annotator")),
        await sign_in(client, db, "r@example.com", Role(task.id, "reviewer")),
        await sign_in(client, db, "d@example.com", Role(task.id, "project_leader", "disabled")),
        await sign_in(client, db, "g@example.com", Role(task.id, "project_leader", "removed")),
        await sign_in(client, db, "n@example.com"),
        await sign_in(client, db, "s@example.com", system_role="super_admin"),
        leader,
    ]

    unsigned = await call(Browser(client), task.id, operation)
    told = [_refused(await call(each, task.id, operation), 404, "NOT_FOUND") for each in people]
    told += [
        _refused(await call(leader, task_id, operation), 404, "NOT_FOUND")
        for task_id in (uuid.uuid4(), archived.id, draft.id, "CANARY-no-task")
    ]

    assert_status(unsigned, 401, "AUTH_REQUIRED")
    assert all(each == told[0] for each in told)


@each_operation
async def test_only_the_role_in_the_path_counts(
    client: httpx.AsyncClient, account_db: AsyncSession, operation: str
) -> None:
    """Somebody who leads the task and works in it finds it as its leader and as nobody else."""
    task = await _task(account_db, await add_creator(account_db))
    roles = ("project_leader", "reviewer", "annotator")
    both = await sign_in(
        client, account_db, "b@example.com", *(Role(task.id, role) for role in roles)
    )

    for role in ("reviewer", "annotator", "CANARY"):
        _refused(await call(both, task.id, operation, role=role), 404, "NOT_FOUND")


@each_operation
async def test_a_cell_that_is_off_is_forbidden_and_only_where_there_is_a_task(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, operation: str
) -> None:
    leader, task_id = await _leader(client, account_db)
    await set_task_cell(matrix_db, "project_leader", "task.detail.view", allowed=False)

    _refused(await call(leader, task_id, operation), 403, "PERMISSION_DENIED")
    _refused(await call(leader, uuid.uuid4(), operation), 404, "NOT_FOUND")


async def test_an_item_nobody_left_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種人處置一次, an ID that does not exist and one that is none."""
    leader, task_id = await _leader(client, account_db)

    for operation in (ITEM, RESOLUTION):
        for item in (uuid.uuid4(), "CANARY-no-item"):
            _refused(await call(leader, task_id, operation, item=item), 404, "NOT_FOUND")


@pytest.mark.parametrize(
    "params", [{"runType": None}, {"runType": "CANARY"}, {"limit": 0}, {"limit": 101}]
)
async def test_a_query_that_cannot_be_read_is_422(
    client: httpx.AsyncClient, account_db: AsyncSession, params: dict[str, Any]
) -> None:
    leader, task_id = await _leader(client, account_db)

    _refused(await call(leader, task_id, ITEMS, **params), 422, "VALIDATION_FAILED")


def _sent(action: str = "annotator", **changes: Any) -> bytes:
    return json.dumps(resolution_body(action, **changes)).encode()


@pytest.mark.parametrize(
    ("content", "field"),
    [
        pytest.param(b"{", None, id="no JSON"),
        pytest.param(b"[]", None, id="no object"),
        pytest.param(_sent(more="CANARY"), None, id="one more"),
        pytest.param(_sent("CANARY"), "action", id="another action"),
        pytest.param(_sent(resolutionRevision=-1), "resolutionRevision", id="before the first"),
        pytest.param(_sent(reason="長" * 501), "reason", id="501 characters"),
        pytest.param(_sent(reason="CANARY\x00"), "reason", id="NUL"),
        pytest.param(_sent(startedAt="2026-12-23T01:00:00"), "startedAt", id="no time zone"),
        pytest.param(_sent(leadTimeMs="1"), "leadTimeMs", id="a text"),
        pytest.param(_sent("custom"), None, id="custom without an answer"),
        pytest.param(_sent("reviewer", customAnswer=CUSTOM), None, id="an answer nobody asked"),
        pytest.param(
            _sent("custom", customAnswer={"value": {"text": "CANARY\x00"}, "bypassed": False}),
            "customAnswer.value",
            id="NUL in an answer",
        ),
    ],
)
async def test_what_cannot_be_read_is_422_and_repeats_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, content: bytes, field: str | None
) -> None:
    leader, task_id = await _leader(client, account_db)

    body = _refused(
        await call(leader, task_id, RESOLUTION, content=content), 422, "VALIDATION_FAILED"
    )

    if field is not None:
        assert [error["field"] for error in body["errors"]] == [field]


def _padded(size: int) -> bytes:
    content = _sent()
    return content + b" " * (size - len(content))


async def _in_pieces(content: bytes) -> AsyncIterator[bytes]:
    """Yield the content without saying how long it is."""
    for start in range(0, len(content), 1 << 20):
        yield content[start : start + (1 << 20)]


async def test_the_body_is_read_after_the_grant_and_up_to_its_limit(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    leader, task_id = await _leader(client, account_db)
    outsider = await sign_in(client, account_db, "o@example.com")
    over = _padded(LIMIT + 1)

    exact = await call(leader, task_id, RESOLUTION, content=_padded(LIMIT))
    declared = await call(leader, task_id, RESOLUTION, content=over)
    unsaid = await call(leader, task_id, RESOLUTION, content=_in_pieces(over))
    unseen = await call(outsider, task_id, RESOLUTION, content=over)
    unsigned = await call(Browser(client), task_id, RESOLUTION, content=over)
    forged = await call(leader, task_id, RESOLUTION, content=over, csrf=False)
    await set_task_cell(matrix_db, "project_leader", "task.detail.view", allowed=False)
    closed = await call(leader, task_id, RESOLUTION, content=over)

    assert_status(exact, 404, "NOT_FOUND")
    for refused in (declared, unsaid):
        assert_status(refused, 413, "ANNOTATION_REQUEST_TOO_LARGE")
    assert_status(unseen, 404, "NOT_FOUND")
    assert_status(unsigned, 401, "AUTH_REQUIRED")
    assert_status(forged, 403, "CSRF_FAILED")
    assert_status(closed, 403, "PERMISSION_DENIED")


# --- an item that is really there -----------------------------------------------------------


async def _left(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Court, Any]:
    """Return a run with a unit whose one item an arbiter took neither side of, and the item."""
    where = await court(client, db, **how)
    unit = where.floor.slots[0]
    await where.jia.sent(unit, {ONE: {"decision": "bypass", "reason": "CANARY-reviewer"}})
    await where.settle(unit, ruled(choice="neither", reason="CANARY-arbiter"))
    [item] = await leader_of(where.floor).ids()
    return where, item


async def _both(who: Browser, task_id: uuid.UUID, item: object, **how: Any) -> list[httpx.Response]:
    """Read an item and resolve it."""
    body = resolution_body("reviewer", reason="CANARY-leader")
    return [
        await call(who, task_id, ITEM, item=item, **how),
        await call(who, task_id, RESOLUTION, item=item, content=body, **how),
    ]


async def _also_leads(where: Court, party: Any) -> Leader:
    """Make somebody of the floor a project leader as well."""
    db, floor = where.floor.db, where.floor
    user = await floor.user_of(party.member)
    await add_membership(db, task_id=floor.ready.id, user_id=user, task_role="project_leader")
    await db.commit()
    return Leader(floor, party.browser)


async def test_every_kind_of_person_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種人處置一次: only a project leader of this task reads and resolves it, and
    nothing is written for the others."""
    db = account_db
    where, item = await _left(client, db)
    floor = where.floor
    elsewhere = await _task(db, await add_creator(db))
    task_id = floor.ready.id
    others = [
        floor.annotators[0].browser,
        where.jia.who.browser,
        where.arbiter.browser,
        await sign_in(client, db, "e@example.com", Role(elsewhere.id, "project_leader")),
        await sign_in(client, db, "x@example.com", Role(task_id, "project_leader", "disabled")),
    ]
    before = (await kept(db)).written()

    for response in await _both(Browser(client), task_id, item):
        assert_status(response, 401, "AUTH_REQUIRED")
    for who in others:
        for response in await _both(who, task_id, item):
            _refused(response, 404, "NOT_FOUND")
    assert (await kept(db)).written() == before
    read, resolved = await _both(floor.ready.leader, task_id, item)

    assert (read.status_code, resolved.status_code) == (200, 200)
    assert "CANARY-arbiter" in read.text
    assert "CANARY" not in resolved.text


async def test_what_is_no_exception_of_the_stage_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same scenario, the items: a vote for a side, one of another stage, an excluded slot."""
    db = account_db
    where, item = await _left(client, db, slots=2)
    second = where.floor.slots[1]
    await where.jia.sent(second, {ONE: {"decision": "bypass", "reason": ""}})
    await where.settle(second, ruled(choice="reviewer"))
    taken = await db.scalar(
        select(AnnotationArbitrationVote.id).where(
            AnnotationArbitrationVote.assignment_id == second
        )
    )
    await db.commit()
    leader, task_id = where.floor.ready.leader, where.floor.ready.id

    refused = [
        *await _both(leader, task_id, taken),
        *await _both(leader, task_id, item, runType="official_run"),
    ]
    await exclude_slot(db, where.floor.slots[0])
    refused += await _both(leader, task_id, item)

    for response in refused:
        _refused(response, 404, "NOT_FOUND")
    assert (await kept(db)).resolutions == []


async def test_a_leader_who_had_a_part_in_the_unit_reads_it_too(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 當事的專案負責人照樣能處置, the reading: he annotated, reviewed or ruled on it."""
    where, item = await _left(client, account_db)
    for party in (where.floor.annotators[0], where.jia.who, where.arbiter):
        assert (await (await _also_leads(where, party)).item(item))["exceptionId"] == item


async def test_whoever_owes_the_annotation_gets_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 自己還沒送出標記的專案負責人什麼都沒有: the refusal is the same whether the item is
    open or resolved, and the list only says that he cannot open it."""
    db = account_db
    where, item = await _left(client, db)
    unit, leader, task_id = where.floor.slots[0], leader_of(where.floor), where.floor.ready.id
    owed = await leader.owes(unit)
    another = await _also_leads(where, where.arbiter)

    async def refused() -> list[Any]:
        return [
            _refused(response, 409, "REVIEW_OWN_ITEM_PENDING")
            for response in await _both(leader.browser, task_id, item)
        ]

    is_open = await refused()
    frame, rows = await leader.frame(), await leader.rows()
    await submit_slot(db, owed, status="saved")
    draft = await refused()
    await another.resolve(item)
    resolved = await refused()

    assert is_open == draft == resolved
    assert (frame["pendingCount"], frame["firstId"]) == (1, None)
    assert [(each["isBlocked"], each["item"]) for each in rows] == [(True, None)]
    assert "CANARY" not in json.dumps([frame, rows])


async def test_once_he_has_submitted_it_he_goes_on(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    where, item = await _left(client, account_db)
    leader = leader_of(where.floor)
    owed = await leader.owes(where.floor.slots[0])
    await submit_slot(account_db, owed)

    assert (await leader.frame())["firstId"] == item
    for response in await _both(leader.browser, where.floor.ready.id, item):
        assert response.status_code == 200
