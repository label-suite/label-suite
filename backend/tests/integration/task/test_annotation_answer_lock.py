"""Once a review was sent, the answer cannot be written any more (spec annotation-answer-lock).

Everything the annotator and the reviewer do goes through the real routes.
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
from tests.support.history import add_slot_on
from tests.support.review_floor import Floor, add_floor
from tests.support.review_sending import really_review
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_official_run, add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

type State = Literal["pending", "disputed", "finalized"]
IN_REVIEW, FINALIZED = "ANNOTATION_IN_REVIEW", "ANNOTATION_FINALIZED"
CLOSED = "ANNOTATION_ROUND_CLOSED"


def _code(kind: RunType, state: State) -> str:
    return FINALIZED if (kind, state) == ("official_run", "finalized") else IN_REVIEW


async def _review(floor: Floor, slot: uuid.UUID, state: State) -> None:
    """Bring the unit of a submitted slot into this state with a real review."""
    if state != "pending":
        settled = state == "finalized"
        await really_review(floor, slot, floor.reviewers[0], settled=settled)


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


@pytest.mark.parametrize(
    ("kind", "state", "lock"),
    [
        ("dry_run", "pending", None),
        ("official_run", "pending", None),
        ("dry_run", "disputed", "in_review"),
        ("official_run", "disputed", "in_review"),
        ("dry_run", "finalized", "in_review"),
        ("official_run", "finalized", "finalized"),
    ],
)
async def test_the_item_says_why_it_cannot_be_changed(
    client: httpx.AsyncClient, account_db: AsyncSession, kind: RunType, state: State, lock: Any
) -> None:
    """Scenario: 讀題目時說得出為什麼不能改. Nothing but ``lock`` tells of the review."""
    floor = await add_floor(client, account_db, kind=kind, slots=2)
    slot, untouched = floor.slots
    await floor.submit(0)
    before = await floor.answer(slot)

    await _review(floor, slot, state)

    assert before["lock"] is None
    assert await floor.answer(slot) == before | {"lock": lock}
    assert (await floor.answer(untouched))["lock"] is None


async def test_an_item_of_a_round_that_is_over_says_so_from_the_start(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 讀題目時說得出為什麼不能改, submitted and never begun."""
    floor = await add_floor(client, account_db, kind="dry_run", slots=2)
    await floor.submit(0)
    await set_task(account_db, floor.ready.id, status="waiting_iaa_confirmation")

    told = [await floor.answer(slot) for slot in floor.slots]

    assert [(each["status"], each["lock"]) for each in told] == [
        ("submitted", "round_closed"),
        ("pending", "round_closed"),
    ]


async def _says_the_same(floor: Floor, slot: uuid.UUID, lock: str) -> None:
    """Check that the item and a write of something else give one reason."""
    codes = {"finalized": FINALIZED, "round_closed": CLOSED, "in_review": IN_REVIEW}
    assert (await floor.answer(slot))["lock"] == lock
    await _refused(floor, slot, label("negative"), code=codes[lock])


async def test_a_completed_task_says_what_a_write_would(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 任務已完成時不能再改 (the read)."""
    floor, trial, official = await _completed(client, account_db)

    await _says_the_same(floor, official, "finalized")
    floor.kind = "dry_run"
    await _says_the_same(floor, trial, "round_closed")


async def test_the_item_tells_the_review_before_his_own_other_role(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 兼任的人之後被審 (the read). The other role has a field of its own."""
    floor = await _reviewed_annotator_who_reviews(client, account_db)
    [slot] = floor.slots

    await _says_the_same(floor, slot, "in_review")
    assert (await floor.answer(slot))["changeableAfterSubmission"] is False


async def test_his_own_other_role_is_no_lock(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    floor = await add_floor(client, account_db)
    user_id = await floor.user_of(floor.annotators[0].member)
    await add_membership(account_db, task_id=floor.ready.id, user_id=user_id, task_role="reviewer")
    await floor.submit(0)

    told = await floor.answer(floor.slots[0])

    assert (told["changeableAfterSubmission"], told["lock"]) == (False, None)


async def test_opening_an_item_fails_when_its_review_cannot_be_read(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 問不到審核的狀態 (the read)."""
    floor = await add_floor(client, account_db)
    await floor.submit(0)

    with _no_review_can_be_read(app.state.engine.sync_engine) as failed:
        refused = await floor.question(floor.slots[0])

    assert len(failed) == 1
    assert_status(refused, 500, "INTERNAL_ERROR")


async def _next_round(floor: Floor) -> uuid.UUID:
    """Publish another round with an item for the first annotator; return its slot."""
    annotator = floor.annotators[0]
    run = await add_trial_round(floor.db, floor.ready.id, holders=[annotator.member])
    [slot] = run.slots
    floor.holders[slot] = annotator
    return slot


async def _writable(floor: Floor, slot: uuid.UUID) -> None:
    """Check that an item takes a draft and then a submission."""
    assert (await floor.answer(slot))["lock"] is None
    ok_data(await floor.write(slot, label("neutral"), action="draft"))
    ok_data(await floor.write(slot, label()))
    assert (await floor.answer(slot))["lock"] is None


async def _after_a_round(floor: Floor, state: State) -> None:
    """Check that an item of the round after a unit in this state can be written."""
    await floor.submit(0)
    await _review(floor, floor.slots[0], state)
    following = await _next_round(floor)
    # The last review of a round ends it, so the next one has to be started.
    await set_task(floor.db, floor.ready.id, status="dry_run_in_progress")
    await _writable(floor, following)


async def test_a_settled_unit_of_the_round_before_locks_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S151] Scenario: 試標不受定稿鎖."""
    await _after_a_round(await add_floor(client, account_db, kind="dry_run"), "finalized")


async def test_a_reviewed_unit_of_another_round_locks_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S159] Scenario: 另一個試標回合不受影響."""
    await _after_a_round(await add_floor(client, account_db, kind="dry_run"), "disputed")


async def test_what_others_submitted_does_not_lock_an_item(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S152] Scenario: 自己還沒送出就沒有鎖."""
    floor = await add_floor(client, account_db, annotators=3)
    [slot] = floor.slots
    states: tuple[State, State] = ("disputed", "finalized")
    for annotator, state in zip(floor.annotators[1:], states, strict=True):
        other = await add_slot_on(account_db, slot, annotator.member)
        floor.holders[other] = annotator
        ok_data(await floor.write(other, label("neutral")))
        await _review(floor, other, state)

    await _writable(floor, slot)


async def test_the_answer_that_led_to_a_settled_unit_stays(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S153] Scenario: 促成定稿的那一筆照常寫入."""
    floor = await add_floor(client, account_db)
    [slot] = floor.slots
    assert (await floor.write(slot, label())).status_code == 200
    records, events, *_ = await stored(account_db)

    await _review(floor, slot, "finalized")

    now = await stored(account_db)
    assert now[0] == records
    assert len(records) == len(events) == 1
    # The review adds an event of its own.
    assert set(map(repr, events)) < set(map(repr, now[1]))


async def test_the_same_item_in_a_new_cycle_begins_without_a_lock(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 退回草稿之後同一筆又派給他."""
    floor = await add_floor(client, account_db, kind="dry_run")
    [old] = floor.slots
    await floor.submit(0)
    revision = (await floor.answer(old))["revision"]
    await _review(floor, old, "disputed")
    await close_current_cycle(account_db, floor.ready.id)
    await set_task(account_db, floor.ready.id, status="dry_run_in_progress")
    again = await _next_round(floor)
    assert await floor.item_of(again) == await floor.item_of(old)

    assert_status(await floor.write(again, label(), revision=revision), 404, "NOT_FOUND")
    await _writable(floor, again)
