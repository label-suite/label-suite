"""Who is let in to what waits for the project leader, in which order, and what a ruling has to look
like.

Covers "沒有能裁的仲裁者時才開放" of the spec leader-rulings, the people, and the errors of its
api-contract. Every refusal goes through the real route, sign-in, memberships and matrix.
"""

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.factories.tasks import add_membership, add_task
from tests.support.annotation_list import ok_data, set_task
from tests.support.arbitration import annotated_by, arbitration_body, ruled
from tests.support.browser import Browser
from tests.support.history import submit_slot
from tests.support.leader_rulings import (
    OPERATIONS,
    POOL,
    RULE,
    RULINGS,
    UNIT,
    Ruler,
    call,
    let_arbitrate,
    ruler_of,
)
from tests.support.review_sending import ONE, kept
from tests.support.review_workspace import ARBITRATION
from tests.support.ruling import Court, court
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.task_lock import WAIT_SECONDS, in_turn
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

each_operation = pytest.mark.parametrize("operation", OPERATIONS)
LIMIT = 5 * 1024 * 1024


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
    """Scenario: 每一種人裁一次, everybody but the last. What else a leader is does not matter."""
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


async def test_a_unit_that_is_not_there_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await _leader(client, account_db)

    for operation in (UNIT, RULE):
        for unit in (uuid.uuid4(), "CANARY-no-unit"):
            _refused(await call(leader, task_id, operation, unit=unit), 404, "NOT_FOUND")


@pytest.mark.parametrize("operation", [RULINGS, POOL])
@pytest.mark.parametrize(
    "params", [{"runType": None}, {"runType": "CANARY"}, {"limit": 0}, {"limit": 101}]
)
async def test_a_query_that_cannot_be_read_is_422(
    client: httpx.AsyncClient, account_db: AsyncSession, operation: str, params: dict[str, Any]
) -> None:
    leader, task_id = await _leader(client, account_db)

    _refused(await call(leader, task_id, operation, **params), 422, "VALIDATION_FAILED")


def _sent(*items: dict[str, Any], **changes: Any) -> bytes:
    return json.dumps(arbitration_body(items or None, **changes)).encode()


@pytest.mark.parametrize(
    ("content", "field"),
    [
        pytest.param(b"{", None, id="no JSON"),
        pytest.param(_sent(more="CANARY"), None, id="one more"),
        pytest.param(_sent(ruled(choice="CANARY")), "items.0.choice", id="another choice"),
        pytest.param(_sent(ruled(reason="長" * 501)), "items.0.reason", id="501 characters"),
        pytest.param(_sent(ruled(reason="CANARY\x00")), "items.0.reason", id="NUL"),
        pytest.param(_sent(startedAt="2026-12-23T01:00:00"), "startedAt", id="no time zone"),
    ],
)
async def test_what_cannot_be_read_is_422_and_repeats_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, content: bytes, field: str | None
) -> None:
    leader, task_id = await _leader(client, account_db)

    body = _refused(await call(leader, task_id, RULE, content=content), 422, "VALIDATION_FAILED")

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

    exact = await call(leader, task_id, RULE, content=_padded(LIMIT))
    declared = await call(leader, task_id, RULE, content=over)
    unsaid = await call(leader, task_id, RULE, content=_in_pieces(over))
    unseen = await call(outsider, task_id, RULE, content=over)
    unsigned = await call(Browser(client), task_id, RULE, content=over)
    forged = await call(leader, task_id, RULE, content=over, csrf=False)
    await set_task_cell(matrix_db, "project_leader", "task.detail.view", allowed=False)
    closed = await call(leader, task_id, RULE, content=over)

    assert_status(exact, 404, "NOT_FOUND")
    for refused in (declared, unsaid):
        assert_status(refused, 413, "ANNOTATION_REQUEST_TOO_LARGE")
    assert_status(unseen, 404, "NOT_FOUND")
    assert_status(unsigned, 401, "AUTH_REQUIRED")
    assert_status(forged, 403, "CSRF_FAILED")
    assert_status(closed, 403, "PERMISSION_DENIED")


# --- a unit that is really open -------------------------------------------------------------


async def _opened(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Court, Any]:
    """Return a run with a unit in dispute that nobody can arbitrate, and the unit."""
    where = await court(client, db, **how)
    unit = where.floor.slots[0]
    await where.jia.sent(unit, {ONE: {"decision": "bypass", "reason": "CANARY-reviewer"}})
    await let_arbitrate(where.floor)
    return where, unit


async def test_every_kind_of_person_reads_it_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種人裁一次, the reading: only a project leader of this task who is active."""
    db = account_db
    where, unit = await _opened(client, db)
    task_id, elsewhere = where.floor.ready.id, await _task(db, await add_creator(db))
    others = [
        where.floor.annotators[0].browser,
        where.jia.who.browser,
        where.arbiter.browser,
        await sign_in(client, db, "e@example.com", Role(elsewhere.id, "project_leader")),
        await sign_in(client, db, "x@example.com", Role(task_id, "project_leader", "disabled")),
    ]
    leader = where.floor.ready.leader

    for operation in (RULINGS, UNIT):
        unsigned = await call(Browser(client), task_id, operation, unit=unit)
        assert_status(unsigned, 401, "AUTH_REQUIRED")
        for who in others:
            _refused(await call(who, task_id, operation, unit=unit), 404, "NOT_FOUND")
        assert (await call(leader, task_id, operation, unit=unit)).status_code == 200


@each_operation
async def test_nobody_but_a_leader_finds_what_is_really_there(
    client: httpx.AsyncClient, account_db: AsyncSession, operation: str
) -> None:
    """The four operations with a unit to rule on and an item in the pool, for each other person:
    the annotator, the reviewer of both units, the arbiter, who left the one item and is a party to
    the other unit, and somebody who leads another task or has none. All of them are told the
    same, which holds nothing of the sides, the reasons or the names, and nothing is written."""
    db = account_db
    where = await court(client, db, slots=2)
    floor, (unit, left) = where.floor, where.floor.slots
    for each in (unit, left):
        await where.jia.sent(each, {ONE: {"decision": "bypass", "reason": "CANARY-reviewer"}})
    await let_arbitrate(floor, where.arbiter.member)
    await where.settle(left, ruled(choice="neither", reason="CANARY-arbiter"))
    await annotated_by(db, unit, await floor.join(where.arbiter.user_id, "annotator"))
    ruler, elsewhere = ruler_of(floor), await _task(db, await add_creator(db))
    body = await ruler.body(unit, reason="CANARY-leader")
    others = {
        "annotator": floor.annotators[0].browser,
        "reviewer": where.jia.who.browser,
        "arbiter": where.arbiter.browser,
        "leader of another": await sign_in(
            client, db, "e@example.com", Role(elsewhere.id, "project_leader")
        ),
        "nobody": await sign_in(client, db, "n@example.com"),
    }
    before = (await kept(db)).written()

    async def ask(who: Browser) -> httpx.Response:
        return await call(who, floor.ready.id, operation, unit=unit, content=body)

    told = {name: _refused(await ask(who), 404, "NOT_FOUND") for name, who in others.items()}

    assert all(each == told["nobody"] for each in told.values())
    assert (await kept(db)).written() == before
    his = await ask(ruler.browser)
    # What the others were not told is there: the refusals are worth something.
    marks = {UNIT: "CANARY-reviewer", POOL: "CANARY-arbiter"}
    assert marks.get(operation, "") in str(ok_data(his))
    if operation in (RULINGS, POOL):
        assert ok_data(his)["total"] == 1


async def test_every_kind_of_person_rules_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種人裁一次, the ruling: nothing is written for the others."""
    db = account_db
    where, unit = await _opened(client, db)
    task_id, elsewhere = where.floor.ready.id, await _task(db, await add_creator(db))
    body = await ruler_of(where.floor).body(unit, reason="CANARY-leader")
    others = [
        where.floor.annotators[0].browser,
        where.jia.who.browser,
        where.arbiter.browser,
        await sign_in(client, db, "e@example.com", Role(elsewhere.id, "project_leader")),
        await sign_in(client, db, "x@example.com", Role(task_id, "project_leader", "disabled")),
    ]
    before = (await kept(db)).written()

    unsigned = await call(Browser(client), task_id, RULE, unit=unit, content=body)
    assert_status(unsigned, 401, "AUTH_REQUIRED")
    for who in others:
        _refused(await call(who, task_id, RULE, unit=unit, content=body), 404, "NOT_FOUND")
    assert (await kept(db)).written() == before

    done = await call(where.floor.ready.leader, task_id, RULE, unit=unit, content=body)
    assert ok_data(done) == {"state": "finalized", "exceptionCount": 0}
    assert done.headers["Cache-Control"] == "private, no-store"


async def test_whose_turn_it_is_does_not_change_when_he_cannot_send(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 輪到的人暫時不能送時通道不換人: he is refused, and so is the other; then he can."""
    db = account_db
    where, unit = await _opened(client, db, slots=2)
    floor, second = where.floor, where.floor.slots[1]
    await where.jia.sent(second, {ONE: {"decision": "bypass", "reason": ""}})
    ruler, body = ruler_of(floor), arbitration_body()

    async def told(of: uuid.UUID) -> tuple[str, str]:
        """Let the arbiter and the leader try; return what each of them is refused with."""
        his = await where.arbiter.ask(ARBITRATION, unit=of, content=body)
        return his.json()["code"], (await ruler.ask(RULE, unit=of, content=body)).json()["code"]

    async def turn(role: str, key: str, *, on: bool) -> None:
        await set_task_cell(matrix_db, role, key, allowed=on)

    before = (await kept(db)).written()
    await let_arbitrate(floor, where.arbiter.member)
    owed = await where.arbiter.owes(unit)
    assert await told(unit) == ("REVIEW_OWN_ITEM_PENDING", "LEADER_RULING_NOT_OPEN")
    await submit_slot(db, owed)
    await turn("reviewer", "annotation.review", on=False)
    assert await told(unit) == ("PERMISSION_DENIED", "LEADER_RULING_NOT_OPEN")
    await turn("reviewer", "annotation.review", on=True)
    assert (await kept(db)).votes == [] == before[1]
    assert (await where.rule(unit)).status_code == 200

    await let_arbitrate(floor)
    owed = await ruler.leader.owes(second)
    assert await told(second) == ("ARBITRATION_NOT_ALLOWED", "REVIEW_OWN_ITEM_PENDING")
    await submit_slot(db, owed)
    await turn("project_leader", "task.detail.view", on=False)
    assert await told(second) == ("ARBITRATION_NOT_ALLOWED", "PERMISSION_DENIED")
    await turn("project_leader", "task.detail.view", on=True)
    assert len((await kept(db)).votes) == 1
    assert (await ruler.rule(second))["state"] == "finalized"


async def test_a_leader_who_is_removed_while_he_waits_finds_nothing(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 等待時被移出名冊而還有別的角色, of a leader who reviews in the task as well."""
    db = account_db
    where, unit = await _opened(client, db)
    floor = where.floor
    himself = await add_membership(
        db, task_id=floor.ready.id, user_id=where.other.user_id, task_role="project_leader"
    )
    await db.commit()
    leaving = Ruler(floor, where.other.browser)
    ruling = leaving.ask(RULE, unit=unit, content=await leaving.body(unit))

    async with asyncio.timeout(3 * WAIT_SECONDS):
        gone, refused = [
            await each for each in await in_turn(app.state.engine, floor.remove(himself.id), ruling)
        ]

    assert gone.status_code == 204, gone.text
    _refused(refused, 404, "NOT_FOUND")
    assert (await kept(db)).votes == []
