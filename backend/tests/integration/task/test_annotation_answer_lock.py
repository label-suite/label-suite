"""Once a review was sent, the answer cannot be written any more (spec annotation-answer-lock).

Everything the annotator does goes through the real routes. The reviews are left the way sending
one will leave them (``tests/support/review_units.py``), until #1229 sends real ones.
"""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any, Literal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_revision import encode
from app.modules.task.work_states import RUN_TYPES, RunType
from tests.factories.tasks import add_membership
from tests.support.annotation_list import ok_data, set_task
from tests.support.annotation_writes import ACTIONS, label, stored
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import review_unit
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_official_run

pytestmark = pytest.mark.integration

type State = Literal["pending", "disputed", "finalized"]
IN_REVIEW, FINALIZED = "ANNOTATION_IN_REVIEW", "ANNOTATION_FINALIZED"
CLOSED = "ANNOTATION_ROUND_CLOSED"


def _code(kind: RunType, state: State) -> str:
    return FINALIZED if (kind, state) == ("official_run", "finalized") else IN_REVIEW


async def _review(floor: Floor, slot: uuid.UUID, state: State) -> None:
    """Leave the unit of a submitted slot in this state."""
    if state != "pending":
        settled = state == "finalized"
        await review_unit(floor.db, slot, floor.reviewers[0], settled=settled)


async def _refused(floor: Floor, slot: uuid.UUID, *outputs: Any, code: str, **how: Any) -> None:
    """Write to a slot, which has to be refused with this code and nothing more."""
    body = assert_status(await floor.write(slot, *outputs, **how), 409, code)
    assert (body["data"], body["errors"]) == (None, None)


@pytest.mark.parametrize("kind", RUN_TYPES)
@pytest.mark.parametrize("state", ["disputed", "finalized"])
async def test_a_reviewed_answer_takes_nothing_else(
    client: httpx.AsyncClient, account_db: AsyncSession, kind: RunType, state: State
) -> None:
    """Scenario: 每一種狀態寫入的結果."""
    floor = await add_floor(client, account_db, kind=kind, slots=2)
    slot, following = floor.slots
    first = ok_data(await floor.write(slot, label()))
    await _review(floor, slot, state)
    before = await stored(account_db)

    for action in ACTIONS:
        await _refused(floor, slot, label("neutral"), action=action, code=_code(kind, state))
    again = ok_data(await floor.write(slot, label()))

    assert again == first
    assert again["nextItemId"] == str(await floor.item_of(following))
    assert await stored(account_db) == before


@pytest.mark.parametrize("kind", RUN_TYPES)
async def test_an_answer_nobody_reviewed_can_still_be_changed(
    client: httpx.AsyncClient, account_db: AsyncSession, kind: RunType
) -> None:
    """Scenario: 每一種狀態寫入的結果, while the unit is pending."""
    floor = await add_floor(client, account_db, kind=kind, slots=2)
    slot = floor.slots[0]
    await floor.submit(0)

    await _refused(
        floor, slot, label("neutral"), action="draft", code="ANNOTATION_ALREADY_SUBMITTED"
    )
    changed = ok_data(await floor.write(slot, label("neutral")))

    assert ok_data(await floor.write(slot, label("neutral"))) == changed
    assert (await floor.answer(slot))["outputs"] == [label("neutral")]


async def test_an_old_revision_is_told_the_same_reason(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 帶著舊的記號也是同一個原因: there is nothing to merge with."""
    floor = await add_floor(client, account_db)
    [slot] = floor.slots
    old = ok_data(await floor.write(slot, label()))["revision"]
    await floor.write(slot, label("neutral"))
    await _review(floor, slot, "disputed")

    for action in ACTIONS:
        await _refused(floor, slot, label("negative"), action=action, revision=old, code=IN_REVIEW)


async def test_a_lost_response_is_told_after_the_review_as_well(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 回應遺失之後才被鎖住. The revision is the one from before the first write."""
    floor = await add_floor(client, account_db, slots=2)
    slot, following = floor.slots
    unread = encode(slot, None, 0)
    first = ok_data(await floor.write(slot, label(), revision=unread))
    await _review(floor, slot, "disputed")

    again = ok_data(await floor.write(slot, label(), revision=unread))

    assert again == first
    assert again["nextItemId"] == str(await floor.item_of(following))
    await _refused(floor, slot, label("neutral"), revision=unread, code=IN_REVIEW)


@contextmanager
def _no_review_can_be_read(engine: Engine) -> Iterator[list[str]]:
    """Let every question about a review fail in the database; yield which ones did."""
    failed: list[str] = []

    def fail(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if statement.startswith("SELECT annotation_review_unit.review_version >"):
            failed.append(statement)
            raise OperationalError(statement, {}, Exception("CANARY-lost"))

    event.listen(engine, "before_cursor_execute", fail)
    try:
        yield failed
    finally:
        event.remove(engine, "before_cursor_execute", fail)


async def test_a_review_that_cannot_be_read_is_not_taken_for_none(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 問不到審核的狀態 (the write)."""
    floor = await add_floor(client, account_db)
    [slot] = floor.slots
    await floor.submit(0)
    before = await stored(account_db)

    with _no_review_can_be_read(app.state.engine.sync_engine) as failed:
        refused = await floor.write(slot, label("neutral"))

    assert len(failed) == 1
    assert_status(refused, 500, "INTERNAL_ERROR")
    assert "CANARY" not in refused.text
    assert await stored(account_db) == before


@pytest.mark.parametrize("action", ACTIONS)
async def test_a_refusal_leaves_no_trace(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Any
) -> None:
    """Scenario: 拒絕沒有歷程: settled, in review and after the end of the round."""
    floor = await add_floor(client, account_db, slots=3)
    settled, disputed, over = floor.slots
    await floor.submit(0, 1, 2)
    await _review(floor, settled, "finalized")
    await _review(floor, disputed, "disputed")
    before = await stored(account_db)

    await _refused(floor, settled, label("neutral"), action=action, code=FINALIZED)
    await _refused(floor, disputed, label("neutral"), action=action, code=IN_REVIEW)
    assert await stored(account_db) == before

    await set_task(account_db, floor.ready.id, status="waiting_iaa_confirmation")
    before = await stored(account_db)
    await _refused(floor, over, label("neutral"), action=action, code=CLOSED)
    assert await stored(account_db) == before


async def _completed(
    client: httpx.AsyncClient, db: AsyncSession
) -> tuple[Floor, uuid.UUID, uuid.UUID]:
    """Return a completed task with a settled slot of the dry run and one of the official run."""
    floor = await add_floor(client, db, kind="dry_run")
    [trial] = floor.slots
    await floor.submit(0)
    await _review(floor, trial, "finalized")
    annotator = floor.annotators[0]
    run = await add_official_run(
        db, floor.ready.id, round_id=uuid.uuid4(), holders=[annotator.member]
    )
    await set_task(db, floor.ready.id, status="official_run_in_progress")
    [official] = run.slots
    floor.holders[official] = annotator
    floor.kind = "official_run"
    ok_data(await floor.write(official, label()))
    await _review(floor, official, "finalized")
    await set_task(db, floor.ready.id, status="completed")
    return floor, trial, official


async def test_nothing_can_be_changed_in_a_completed_task(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 任務已完成時不能再改 (the write)."""
    floor, trial, official = await _completed(client, account_db)
    before = await stored(account_db)

    await _refused(floor, official, label("neutral"), code=FINALIZED)
    floor.kind = "dry_run"
    await _refused(floor, trial, label("neutral"), code=CLOSED)

    assert await stored(account_db) == before


async def _reviewed_annotator_who_reviews(client: httpx.AsyncClient, db: AsyncSession) -> Floor:
    """Return a floor whose annotator also reviews, and whose submitted answer was reviewed."""
    floor = await add_floor(client, db)
    user_id = await floor.user_of(floor.annotators[0].member)
    await add_membership(db, task_id=floor.ready.id, user_id=user_id, task_role="reviewer")
    await floor.submit(0)
    await _refused(floor, floor.slots[0], label("neutral"), code="ANNOTATION_SUBMISSION_FINAL")
    await _review(floor, floor.slots[0], "disputed")
    return floor


async def test_the_review_comes_before_his_own_other_role(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 兼任的人之後被審 (the write)."""
    floor = await _reviewed_annotator_who_reviews(client, account_db)

    await _refused(floor, floor.slots[0], label("neutral"), code=IN_REVIEW)
