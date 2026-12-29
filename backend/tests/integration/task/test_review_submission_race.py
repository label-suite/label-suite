"""Sending a review while something else happens to the same unit (spec review-submission "看的不是
最新的答案就不寫入", "重送得到同一個結果，別的內容不覆蓋", "和別的動作同時發生時不卡住也不寫錯",
"拒絕不必等別人的寫入"; annotation-review-submission system-design §同時發生).

Every pair is two real connections and goes through the real routes, in both orders. The first one
is stopped with its locks taken, and the second one is seen to wait before the first goes on.
Nothing sleeps, and whatever takes too long is a deadlock. ``overlapping`` really meets on SQLite
too; ``in_order`` runs one after the other there, because it has one writer at a time. A change of
the members at the same time is in ``test_review_submission_race_members.py``, and the annotator's
side of the first pair in ``test_annotation_answer_lock_race.py``.
"""

import asyncio
import uuid
from collections.abc import AsyncIterator, Coroutine
from contextlib import asynccontextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import AnnotationReviewUnit, TaskAnnotationAssignment, TaskMembership
from tests.support.annotation_list import ok_data
from tests.support.annotation_writes import label
from tests.support.overlap import in_order, overlapping
from tests.support.review_sending import ONE, Kept, Sender, desk, kept, sender
from tests.support.review_workspace import DRAFT, decision, draft_body
from tests.support.task_authz import assert_status
from tests.support.task_lock import WAIT_SECONDS, touch

pytestmark = pytest.mark.integration

REVIEWED = "INSERT INTO annotation_review_submission_revision"
"""A review stands here with all its locks taken."""
ANSWERED = "INSERT INTO annotation_history_event"
"""An annotator stands here with his locks taken and the answer written."""
FIRST_DRAFT = "INSERT INTO annotation_review_draft"
LATER_DRAFT = "UPDATE annotation_review_draft SET decision_payload="
"""Whoever saves a draft stands at one of these with the unit locked."""
REVIEW_BEGINS = "UPDATE task SET"
ANNOTATOR_BEGINS = "UPDATE task_membership SET last_activity_at="

DISPUTE = {ONE: {**label("negative"), "decision": "modify", "reason": "one"}}


@pytest.fixture
def engine(app: FastAPI, client: httpx.AsyncClient) -> AsyncEngine:
    """Return the engine the app serves its requests with, once ``client`` has started it."""
    found: AsyncEngine = app.state.engine
    return found


def _written(now: Kept) -> tuple[int, int, int]:
    """Return how many reviews, reviewed units and events of reviews there are."""
    events = [each for each in now.events if each.actor_task_role == "reviewer"]
    return len(now.revisions), sum(each.review_version for each in now.units), len(events)


# --- the annotator changes the answer ---------------------------------------------------


async def test_an_answer_that_is_changed_first_is_not_reviewed(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 標記員先改過 (04-02-S409). The review was allowed when it was looked at first."""
    floor, jia = await desk(client, account_db)
    [slot] = floor.slots
    body = await jia.body(slot, DISPUTE)

    changed, refused = await overlapping(
        engine,
        await floor.sending(slot, label("neutral")),
        jia.send_body(slot, body),
        stop_before=ANSWERED,
        then_at=REVIEW_BEGINS,
    )

    ok_data(changed)
    assert_status(refused, 409, "REVIEW_ANSWER_CHANGED")
    now = await kept(account_db)
    assert _written(now) == (0, 0, 0)
    assert now.active[jia.who.member] is None
    assert (await jia.sent(slot, DISPUTE))["state"] == "disputed"


async def test_an_answer_that_is_changed_later_is_locked(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 標記員先改過, the review first."""
    floor, jia = await desk(client, account_db)
    [slot] = floor.slots
    before = (await kept(account_db)).records

    sent, refused = await overlapping(
        engine,
        jia.send_body(slot, await jia.body(slot, DISPUTE)),
        await floor.sending(slot, label("neutral")),
        stop_before=REVIEWED,
        then_at=ANNOTATOR_BEGINS,
    )

    assert ok_data(sent)["state"] == "disputed"
    assert_status(refused, 409, "ANNOTATION_IN_REVIEW")
    now = await kept(account_db)
    assert (_written(now), now.records) == ((1, 1, 1), before)


# --- two windows ------------------------------------------------------------------------


@pytest.mark.parametrize("same", [False, True], ids=["other content", "the same"])
async def test_two_windows_send_at_the_same_time(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, same: bool
) -> None:
    """Scenario: 兩個視窗同時送不同的內容; the same content is one review and two answers."""
    floor, jia = await desk(client, account_db)
    [slot] = floor.slots
    first = await jia.body(slot, DISPUTE)
    second = first if same else await jia.body(slot, {ONE: {"decision": "bypass"}})

    one, other = await overlapping(
        engine,
        jia.send_body(slot, first),
        jia.send_body(slot, second),
        stop_before=REVIEWED,
        then_at=REVIEW_BEGINS,
    )

    if same:
        assert ok_data(one) == ok_data(other)
    else:
        ok_data(one)
        assert_status(other, 409, "REVIEW_SUBMISSION_CONFLICT")
        assert "negative" not in other.text
    now = await kept(account_db)
    assert _written(now) == (1, 1, 1)
    assert now.revisions[0].decision_payload["outputs"][0]["reason"] == "one"


# --- saving a draft ---------------------------------------------------------------------


async def _saving(
    jia: Sender, slot: uuid.UUID, reason: str, revision: str = "none"
) -> Coroutine[Any, Any, httpx.Response]:
    """Return the request that saves a decision, not sent yet."""
    mark = (await jia.who.unit(slot))["answer"]["outputs"][0]["answerMark"]
    chosen = decision(ONE, "bypass", reason=reason, mark=mark)
    return jia.who.ask(DRAFT, unit=slot, content=draft_body([chosen], revision))


@pytest.mark.parametrize("again", [False, True], ids=["first draft", "changed draft"])
@pytest.mark.parametrize("saved_first", [True, False], ids=["saved first", "sent first"])
async def test_a_draft_of_the_same_unit_never_outlives_the_review(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    saved_first: bool,
    again: bool,
) -> None:
    """Scenario: 送出審核和每一種動作同時發生, with a draft. The two share the unit alone."""
    floor, jia = await desk(client, account_db)
    [slot] = floor.slots
    revision = "none"
    if again:
        revision = ok_data(await (await _saving(jia, slot, "before")))["revision"]
    save = await _saving(jia, slot, "now", revision)
    send = jia.send_body(slot, await jia.body(slot, DISPUTE))

    if saved_first:
        stop = LATER_DRAFT if again else FIRST_DRAFT
        saved, sent = await in_order(engine, save, send, stop_before=stop)
        ok_data(saved)
    else:
        sent, saved = await in_order(engine, send, save, stop_before=REVIEWED)
        assert_status(saved, 409, "REVIEW_UNIT_NOT_REVIEWABLE")

    assert ok_data(sent)["state"] == "disputed"
    now = await kept(account_db)
    assert _written(now) == (1, 1, 1)
    assert all(each.invalidated_at is not None for each in now.drafts)
    assert len(now.drafts) == (1 if again or saved_first else 0)


async def test_nobody_waits_who_works_on_something_else(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 別的單位不必等: his draft of another unit, and somebody else's first submission."""
    floor, jia = await desk(client, account_db, slots=2)
    slot, other = floor.slots
    save = await _saving(jia, other, "elsewhere")

    sent, saved = await in_order(
        engine,
        jia.send_body(slot, await jia.body(slot, DISPUTE)),
        save,
        stop_before=REVIEWED,
        waits=False,
    )

    ok_data(sent)
    ok_data(saved)
    [draft] = (await kept(account_db)).drafts
    assert (draft.assignment_id, draft.invalidated_at) == (other, None)


# --- refusals ---------------------------------------------------------------------------


@asynccontextmanager
async def _held(engine: AsyncEngine, task_id: uuid.UUID, slot: uuid.UUID) -> AsyncIterator[None]:
    """Hold everything a review locks on another connection, and give it back unchanged."""
    unit, assignment, member = AnnotationReviewUnit, TaskAnnotationAssignment, TaskMembership
    async with engine.connect() as conn:
        await conn.execute(touch(task_id))
        await conn.execute(
            select(member.id).where(member.task_id == task_id).with_for_update(key_share=True)
        )
        await conn.execute(select(assignment.id).where(assignment.id == slot).with_for_update())
        await conn.execute(
            update(unit)
            .where(unit.assignment_id == slot)
            .values(review_version=unit.review_version)
        )
        yield
        await conn.rollback()


async def test_whoever_is_refused_waits_for_nobody(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 拒絕不必等別人的寫入, on both databases; a repeat does not wait either."""
    db = account_db
    floor, jia = await desk(client, db, slots=2, reviewers=3)
    slot, reviewed = floor.slots
    yi = await sender(client, floor, floor.reviewers[1])
    owing = await sender(client, floor, floor.reviewers[2])
    body = await jia.body(slot)
    unfinished = await jia.body(slot, {ONE: {"decision": None}})
    done = await jia.body(reviewed, DISPUTE)
    ok_data(await jia.send_body(reviewed, done))
    await owing.who.owes(slot)
    refusals = (
        (owing, slot, body, 409, "REVIEW_OWN_ITEM_PENDING"),
        (yi, slot, body, 409, "REVIEW_UNIT_NOT_REVIEWABLE"),
        (jia, slot, body | {"answerRevision": "x"}, 409, "REVIEW_ANSWER_CHANGED"),
        (jia, slot, unfinished, 400, "REVIEW_INVALID"),
        (jia, slot, body | {"reviewRevision": "7"}, 409, "REVIEW_SUBMISSION_CONFLICT"),
    )

    for unit in (slot, reviewed):
        async with _held(engine, floor.ready.id, unit), asyncio.timeout(WAIT_SECONDS):
            if unit == reviewed:
                ok_data(await jia.send_body(reviewed, done))
                continue
            for who, asked, sent, status, code in refusals:
                assert_status(await who.send_body(asked, sent), status, code)

    assert _written(await kept(db)) == (1, 1, 1)
