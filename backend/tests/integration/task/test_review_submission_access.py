"""What a request that sends a review has to look like, and when that is looked at (spec
review-submission; api-contract §updateReviewSubmission, §錯誤), and who may send which unit
("只有單位歸他的審核員送得出去").

That everybody who is not a reviewer finds nothing, and that a role that is switched off is
forbidden, is in ``test_review_authorization.py`` with the other operations.
"""

import json
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskReviewerRosterMember
from tests.factories.tasks import add_task
from tests.support.annotation_list import exclude_slot
from tests.support.annotation_writes import label
from tests.support.browser import Browser
from tests.support.history import add_person, submit_slot
from tests.support.publications import end_round
from tests.support.review_sending import ONE, Sender, desk, kept, sender
from tests.support.review_units import give_unit
from tests.support.review_workspace import (
    NOBODYS_UNIT,
    SUBMISSION,
    Reviewer,
    call,
    decision,
    review_body,
    reviewed,
)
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


def _changed(**changes: Any) -> bytes:
    return json.dumps(review_body([reviewed() | changes])).encode()


@pytest.mark.parametrize(
    ("content", "field"),
    [
        pytest.param(b"{", None, id="no JSON"),
        pytest.param(b"[]", None, id="no object"),
        pytest.param(json.dumps(review_body(more=1)).encode(), None, id="one more"),
        pytest.param(
            json.dumps(review_body(answer_revision="CANARY" * 22)).encode(),
            "answerRevision",
            id="too long an answer revision",
        ),
        pytest.param(
            json.dumps(review_body(review_revision="CANARY" * 22)).encode(),
            "reviewRevision",
            id="too long a review revision",
        ),
        pytest.param(
            json.dumps(review_body(startedAt="2026-12-23T01:00:00")).encode(),
            "startedAt",
            id="no time zone",
        ),
        pytest.param(json.dumps(review_body(leadTimeMs="1")).encode(), "leadTimeMs", id="a text"),
        pytest.param(
            json.dumps(review_body() | {"outputs": None}).encode(), "outputs", id="no list"
        ),
        pytest.param(_changed(decision="CANARY"), "outputs.0.decision", id="another decision"),
        pytest.param(_changed(reason=None), "outputs.0.reason", id="no reason"),
        pytest.param(_changed(reason="長" * 501), "outputs.0.reason", id="501 characters"),
        pytest.param(_changed(reason="CANARY\x00"), "outputs.0.reason", id="NUL"),
        pytest.param(_changed(bypassed=1), "outputs.0.bypassed", id="no boolean"),
        pytest.param(_changed(edited=True), None, id="says that it was changed"),
    ],
)
async def test_what_cannot_be_read_is_422_and_repeats_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, content: bytes, field: str | None
) -> None:
    caller, task_id = await _reviewer(client, account_db)

    response = await call(caller, task_id, SUBMISSION, content=content)

    body = assert_status(response, 422, "VALIDATION_FAILED")
    if field is not None:
        assert [error["field"] for error in body["errors"]] == [field]
    assert "CANARY" not in response.text


async def test_a_missing_decision_and_five_hundred_characters_can_be_read(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Both get as far as looking for the unit; counted in code points an emoji is one."""
    caller, task_id = await _reviewer(client, account_db)

    for sent in (reviewed(chosen=None), reviewed(label(), "modify", reason="😀" * 500)):
        response = await call(caller, task_id, SUBMISSION, content=review_body([sent]))
        assert_status(response, 404, "NOT_FOUND")


def _padded(size: int) -> bytes:
    content = json.dumps(review_body()).encode()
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

    exact = await call(caller, task_id, SUBMISSION, content=_padded(LIMIT))
    declared = await call(caller, task_id, SUBMISSION, content=over)
    unsaid = await call(caller, task_id, SUBMISSION, content=_in_pieces(over))
    unseen = await call(outsider, task_id, SUBMISSION, content=over)
    unsigned = await call(Browser(client), task_id, SUBMISSION, content=over)
    forged = await call(caller, task_id, SUBMISSION, content=over, csrf=False)
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    closed = await call(caller, task_id, SUBMISSION, content=over)

    assert_status(exact, 404, "NOT_FOUND")
    for refused in (declared, unsaid):
        assert_status(refused, 413, "ANNOTATION_REQUEST_TOO_LARGE")
    assert_status(unseen, 404, "NOT_FOUND")
    assert_status(unsigned, 401, "AUTH_REQUIRED")
    assert_status(forged, 403, "CSRF_FAILED")
    assert_status(closed, 403, "PERMISSION_DENIED")


# --- who may send which unit ------------------------------------------------------------

CHANGED = {ONE: {**label("negative"), "decision": "modify", "reason": "CANARY-reason"}}
CLOSED = (409, "REVIEW_UNIT_NOT_REVIEWABLE")
MISSING = (404, "NOT_FOUND")


async def _off_the_roster(db: AsyncSession, member: uuid.UUID) -> None:
    roster = TaskReviewerRosterMember
    await db.execute(delete(roster).where(roster.reviewer_membership_id == member))
    await db.commit()


async def test_everybody_sends_one_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種人送一次. Only the unit's own reviewer is let in, and nobody is told more."""
    db = account_db
    floor, jia = await desk(client, db, slots=5, reviewers=4)
    waiting, his_off, his_again, settled, excluded = floor.slots
    _, off, again, yi = floor.reviewers
    away = await sender(client, floor, off)
    await give_unit(db, his_off, off)
    await away.sent(his_off, CHANGED)
    await _off_the_roster(db, off)
    left = await sender(client, floor, again)
    await give_unit(db, his_again, again)
    await left.sent(his_again, CHANGED)
    account = await floor.user_of(again)
    assert (await floor.remove(again)).status_code == 204
    back = Sender(Reviewer(floor, left.who.browser, await floor.join(account), account), left.seen)
    await jia.sent(settled)
    await exclude_slot(db, excluded)
    body = await jia.body(waiting)
    before = (await kept(db)).written()

    async def told(browser: Browser, unit: object, sent: Any = body, **how: Any) -> Any:
        response = await call(browser, floor.ready.id, SUBMISSION, unit=unit, content=sent, **how)
        assert response.json()["data"] is None
        for word in ("CANARY", "negative", "@example.com", str(jia.who.member)):
            assert word not in response.text
        return response.status_code, response.json()["code"]

    other = await sender(client, floor, yi)
    # The two who had their say send something else than before.
    theirs = {unit: await who.body(unit) for who, unit in ((away, his_off), (back, his_again))}
    anew = await jia.body(settled, CHANGED)
    got = [
        await told(Browser(client), waiting),
        await told(floor.annotators[0].browser, waiting),
        await told(floor.ready.leader, waiting),
        await told(other.who.browser, waiting),
        await told(away.who.browser, his_off, theirs[his_off]),
        await told(back.who.browser, his_again, theirs[his_again]),
        await told(jia.who.browser, settled, anew),
        await told(jia.who.browser, waiting, runType="official_run"),
        await told(jia.who.browser, excluded),
        await told(jia.who.browser, NOBODYS_UNIT),
        await told(jia.who.browser, "CANARY-no-unit"),
    ]

    assert got == [(401, "AUTH_REQUIRED"), MISSING, MISSING, *[CLOSED] * 4, *[MISSING] * 4]
    assert (await kept(db)).written() == before
    assert (await jia.sent(waiting))["state"] == "finalized"


async def test_only_the_acting_role_decides(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """[06-02-S45] 工作區只依作用角色: a leader's own cell neither opens nor closes it."""
    floor, jia = await desk(client, account_db)
    [unit] = floor.slots
    await add_person(account_db, floor.ready.id, "project_leader", user_id=jia.who.user_id)
    body = await jia.body(unit)
    before = (await kept(account_db)).written()

    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    refused = await jia.send_body(unit, body)
    assert_status(refused, 403, "PERMISSION_DENIED")
    assert (await kept(account_db)).written() == before
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=True)
    for key in ("annotation.annotate", "task.members.manage"):
        await set_task_cell(matrix_db, "project_leader", key, allowed=False)

    assert (await jia.send_body(unit, body)).status_code == 200


async def test_an_item_that_became_his_to_annotate_meanwhile_is_not_reviewed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 開著時才輪到自己標就不能送出 (04-02-S388), the platform's part."""
    floor, jia = await desk(client, account_db)
    [unit] = floor.slots
    marks = (await jia.who.unit(unit))["answer"]["outputs"]
    chosen = decision(ONE, "bypass", reason="CANARY-draft", mark=marks[0]["answerMark"])
    assert (await jia.who.save(unit, chosen, revision="none")).status_code == 200
    body = await jia.body(unit, CHANGED)
    own = await jia.who.owes(unit)
    before = (await kept(account_db)).written()

    # Whatever else is wrong, this is said first.
    for sent in (body, body | {"answerRevision": "x"}, body | {"outputs": []}):
        response = await jia.send_body(unit, sent)
        assert_status(response, 409, "REVIEW_OWN_ITEM_PENDING")
        assert "CANARY" not in response.text and "positive" not in response.text

    assert (await kept(account_db)).written() == before
    await submit_slot(account_db, own)
    [restored] = (await jia.who.unit(unit))["draft"]["decisions"]
    assert restored["reason"] == "CANARY-draft"


async def test_the_unit_of_a_round_that_ended_takes_no_review(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """It is still shown until the next round, but nothing waits for it any more."""
    floor, jia = await desk(client, account_db)
    [unit] = floor.slots
    await end_round(account_db, floor.ready.id)
    before = (await kept(account_db)).written()

    assert_status(await jia.send(unit), 409, "REVIEW_SUBMISSION_CONFLICT")
    assert (await kept(account_db)).written() == before
