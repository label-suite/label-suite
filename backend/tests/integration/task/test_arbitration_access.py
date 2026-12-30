"""What a request that rules on a unit has to look like, when that is looked at, and who may rule on
which unit.

Covers "只有不是當事人的仲裁者裁得了" of the spec review-arbitration, and the errors of the
annotation-arbitration api-contract.

That everybody who is not a reviewer finds nothing, and that a role that is switched off is
forbidden, is in ``test_review_authorization.py`` with the other operations.
"""

import json
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.auth import Principal
from app.core.authz import PermissionDeniedError
from app.core.permissions import PermissionKey
from app.modules.task.service import TaskRoleReader
from tests.factories.tasks import add_task
from tests.support.annotation_list import exclude_slot
from tests.support.annotation_writes import label
from tests.support.arbitration import arbitration_body, ruled
from tests.support.authz import matrix_authorizer
from tests.support.browser import Browser
from tests.support.history import add_person, submit_slot
from tests.support.review_floor import Floor
from tests.support.review_list import make_arbiter
from tests.support.review_sending import ONE, Sender, kept
from tests.support.review_units import give_unit
from tests.support.review_workspace import ARBITRATION, NOBODYS_UNIT, UNIT, call
from tests.support.ruling import court
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

LIMIT = 5 * 1024 * 1024


async def _reviewer(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Browser, Any]:
    """Return a reviewer of a published task in which nothing was submitted."""
    task = await add_task(
        db, created_by=await add_creator(db), name="CANARY", status="dry_run_in_progress"
    )
    await add_trial_round(db, task.id)
    return await sign_in(client, db, "r@example.com", Role(task.id, "reviewer")), task.id


def _sent(**changes: Any) -> bytes:
    return json.dumps(arbitration_body(**changes)).encode()


def _item(**changes: Any) -> bytes:
    return _sent(items=[ruled(**changes)])


@pytest.mark.parametrize(
    ("content", "field"),
    [
        pytest.param(b"{", None, id="no JSON"),
        pytest.param(b"[]", None, id="no object"),
        pytest.param(_sent(more=1), None, id="one more"),
        pytest.param(_sent(review_revision="CANARY" * 22), "reviewRevision", id="too long"),
        pytest.param(_sent(startedAt="2026-12-23T01:00:00"), "startedAt", id="no time zone"),
        pytest.param(_sent(leadTimeMs="1"), "leadTimeMs", id="a text"),
        pytest.param(
            json.dumps(arbitration_body() | {"items": None}).encode(), "items", id="no list"
        ),
        pytest.param(_item(choice="CANARY"), "items.0.choice", id="another choice"),
        pytest.param(_item(reason=None), "items.0.reason", id="no reason"),
        pytest.param(_item(reason="長" * 501), "items.0.reason", id="501 characters"),
        pytest.param(_item(reason="CANARY\x00"), "items.0.reason", id="NUL"),
        pytest.param(_item(item_key="CANARY\x00"), "items.0.itemKey", id="NUL in a key"),
        pytest.param(_item(itemKey=1), "items.0.itemKey", id="a key that is no text"),
        pytest.param(_item(value="CANARY"), None, id="a value"),
    ],
)
async def test_what_cannot_be_read_is_422_and_repeats_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, content: bytes, field: str | None
) -> None:
    caller, task_id = await _reviewer(client, account_db)

    response = await call(caller, task_id, ARBITRATION, content=content)

    body = assert_status(response, 422, "VALIDATION_FAILED")
    if field is not None:
        assert [error["field"] for error in body["errors"]] == [field]
    assert "CANARY" not in response.text


async def test_an_item_nobody_decided_and_five_hundred_characters_can_be_read(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Both get as far as looking for the unit; counted in code points an emoji is one."""
    caller, task_id = await _reviewer(client, account_db)

    for content in (_item(choice=None), _item(reason="😀" * 500), _sent(items=[])):
        response = await call(caller, task_id, ARBITRATION, content=content)
        assert_status(response, 404, "NOT_FOUND")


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
    caller, task_id = await _reviewer(client, account_db)
    outsider = await sign_in(client, account_db, "o@example.com")
    over = _padded(LIMIT + 1)

    exact = await call(caller, task_id, ARBITRATION, content=_padded(LIMIT))
    declared = await call(caller, task_id, ARBITRATION, content=over)
    unsaid = await call(caller, task_id, ARBITRATION, content=_in_pieces(over))
    unseen = await call(outsider, task_id, ARBITRATION, content=over)
    unsigned = await call(Browser(client), task_id, ARBITRATION, content=over)
    forged = await call(caller, task_id, ARBITRATION, content=over, csrf=False)
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    closed = await call(caller, task_id, ARBITRATION, content=over)

    assert_status(exact, 404, "NOT_FOUND")
    for refused in (declared, unsaid):
        assert_status(refused, 413, "ANNOTATION_REQUEST_TOO_LARGE")
    assert_status(unseen, 404, "NOT_FOUND")
    assert_status(unsigned, 401, "AUTH_REQUIRED")
    assert_status(forged, 403, "CSRF_FAILED")
    assert_status(closed, 403, "PERMISSION_DENIED")


# --- who may rule on which unit ---------------------------------------------------------

DISPUTE = {ONE: {**label("negative"), "decision": "modify", "reason": "CANARY-reason"}}
MISSING, CLOSED = (404, "NOT_FOUND"), (409, "ARBITRATION_NOT_ALLOWED")


async def _told(who: Browser, floor: Floor, unit: object, **how: Any) -> tuple[int, str]:
    """Send a whole ruling and return how it was refused; the refusal tells nothing more."""
    how = {"content": arbitration_body()} | how
    response = await call(who, floor.ready.id, ARBITRATION, unit=unit, **how)
    assert response.json()["data"] is None, response.text
    for word in ("CANARY", "negative", "positive", "@example.com"):
        assert word not in response.text
    return response.status_code, response.json()["code"]


async def test_everybody_rules_once(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """Scenario: 每一種人裁一次. Only an arbiter who is no party is let in."""
    db = account_db
    where = await court(client, db)
    floor, [unit] = where.floor, where.floor.slots
    party = Sender(where.other)
    await give_unit(db, unit, party.who.member)
    await party.sent(unit, DISPUTE)
    annotator = floor.annotators[0]
    as_arbiter = await floor.join(await floor.user_of(annotator.member))
    await make_arbiter(floor, as_arbiter)
    before = (await kept(db)).written()

    got = [
        await _told(Browser(client), floor, unit),
        await _told(annotator.browser, floor, unit, role="annotator"),
        await _told(floor.ready.leader, floor, unit),
        await _told(where.jia.who.browser, floor, unit),
        await _told(party.who.browser, floor, unit),
        await _told(annotator.browser, floor, unit),
    ]
    assert (await kept(db)).written() == before
    account = party.who.user_id
    assert (await floor.remove(party.who.member)).status_code == 204
    await make_arbiter(floor, await floor.join(account))
    got.append(await _told(party.who.browser, floor, unit))

    assert got == [(401, "AUTH_REQUIRED"), MISSING, MISSING, *[CLOSED] * 4]
    assert (await kept(db)).votes == []
    assert (await where.settle(unit))["state"] == "finalized"


async def test_a_unit_that_is_not_in_dispute_takes_no_ruling(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種人裁一次, the units: pending, settled, of another stage and excluded."""
    db = account_db
    where = await court(client, db, slots=4)
    pending, settled, elsewhere, excluded = where.floor.slots
    await where.jia.sent(settled)
    for unit in (elsewhere, excluded):
        await where.jia.sent(unit, DISPUTE)
    await exclude_slot(db, excluded)
    who, floor = where.arbiter.browser, where.floor
    before = (await kept(db)).written()

    changed = (409, "ARBITRATION_REVIEW_CHANGED")
    for unit, revision, wanted in (
        (pending, "0", changed),
        (pending, "1", changed),
        (settled, "1", changed),
        (excluded, "1", MISSING),
        (NOBODYS_UNIT, "1", MISSING),
        ("CANARY-no-unit", "1", MISSING),
    ):
        sent = arbitration_body(review_revision=revision)
        assert await _told(who, floor, unit, content=sent) == wanted
    assert await _told(who, floor, elsewhere, runType="official_run") == MISSING
    assert (await kept(db)).written() == before


async def test_an_arbiter_who_still_has_to_annotate_the_item_learns_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 自己還沒送出標記的仲裁者什麼都沒有."""
    db = account_db
    where = await court(client, db, slots=4)
    disputed, ruled_on, settled, _ = where.floor.slots
    for unit in (disputed, ruled_on, settled):
        await where.jia.sent(unit, DISPUTE)
    await where.settle(ruled_on, ruled(choice="neither", reason="CANARY-why"), by=where.other)
    await where.settle(settled, by=where.other)
    own = [await where.arbiter.owes(unit) for unit in where.floor.slots]
    before = (await kept(db)).written()

    told = []
    for unit in where.floor.slots:
        for response in (
            await where.arbiter.ask(UNIT, unit=unit),
            await where.rule(unit),
            await where.rule(unit, revision="x"),
        ):
            body = assert_status(response, 409, "REVIEW_OWN_ITEM_PENDING")
            del body["traceId"], body["timestamp"]
            told.append(body)

    assert all(each == told[0] for each in told)
    assert (await kept(db)).written() == before
    await submit_slot(db, own[0])
    assert (await where.settle(disputed))["state"] == "finalized"


async def test_the_keys_that_are_not_in_use_decide_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-02-S39] 待啟用的鍵按認不得的鍵拒絕; ruling goes by a reviewer's cell and the unit."""
    db = account_db
    where = await court(client, db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    task_id, authorizer = where.floor.ready.id, matrix_authorizer(TaskRoleReader())

    leader = await add_person(db, task_id, "project_leader")
    for user_id in (where.arbiter.user_id, leader.user_id):
        principal = Principal(user_id=user_id, session_id=uuid.uuid4(), role="user")
        for key in (
            PermissionKey.ANNOTATION_DISPUTE_ADJUDICATE,
            PermissionKey.ANNOTATION_EXCEPTION_RESOLVE,
        ):
            with pytest.raises(PermissionDeniedError):
                await authorizer.authorize(principal, key, db, task_id=task_id)
    await db.commit()

    assert (await where.settle(unit))["state"] == "finalized"
