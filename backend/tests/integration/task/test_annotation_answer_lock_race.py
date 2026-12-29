"""An annotator changes an answer while its review is sent (design D3).

Covers "和送出審核同時發生時只有一種結果" of the spec annotation-answer-lock.

Every pair is two real connections on both databases, in both orders: the first one is stopped with
its locks taken and its writes sent, and the second one is seen to wait before the first goes on.
Nothing sleeps, and whatever takes too long is a deadlock. The review is that of
``tests/support/review_units.py``, which locks through ``lock_for_review``; #1229 puts the real one
in its place.
"""

import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import AnnotationReviewRevision, AnnotationReviewUnit
from app.modules.task.work_states import RUN_TYPES, RunType
from tests.support.annotation_list import ok_data
from tests.support.annotation_writes import ACTIONS, Action, label
from tests.support.history import add_person, add_slot_on
from tests.support.overlap import in_order, overlapping
from tests.support.review_floor import Annotator, Floor, add_floor
from tests.support.review_units import give_unit, seen_answer, send_review
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

REVIEWED = "INSERT INTO annotation_review_submission_revision"
"""The review stands here with its locks taken and the unit written, not committed."""
ANSWERED = "INSERT INTO annotation_history_event"
"""The annotator stands here with his locks taken and the answer written, not committed."""
ANNOTATOR_BEGINS = "UPDATE task_membership SET last_activity_at="
REVIEW_BEGINS = "UPDATE task SET"
"""The first statement of each. PostgreSQL goes on from it to the lock the two share, and SQLite
waits with it, because it is a write."""


@pytest.fixture
def engine(app: FastAPI, client: httpx.AsyncClient) -> AsyncEngine:
    """Return the engine the app serves its requests with, once ``client`` has started it."""
    found: AsyncEngine = app.state.engine
    return found


async def _submitted(floor: Floor) -> tuple[uuid.UUID, str]:
    """Submit the first slot, for the first reviewer; return it and what he sees of it."""
    slot = floor.slots[0]
    await floor.submit(0)
    await give_unit(floor.db, slot, floor.reviewers[0])
    return slot, await seen_answer(floor.db, slot)


async def _reviews(db: AsyncSession, slot: uuid.UUID) -> tuple[int, bool, int]:
    """Return the unit's version, whether it is settled, and how many revisions there are."""
    await db.rollback()
    unit, revision = AnnotationReviewUnit, AnnotationReviewRevision
    version, settled = (
        await db.execute(
            select(unit.review_version, unit.settled_at.is_not(None)).where(
                unit.assignment_id == slot
            )
        )
    ).one()
    sent = await db.scalar(
        select(func.count()).select_from(revision).where(revision.assignment_id == slot)
    )
    await db.rollback()
    return version, bool(settled), sent or 0


@pytest.mark.parametrize("action", ACTIONS)
@pytest.mark.parametrize("settled", [False, True], ids=["disputed", "finalized"])
@pytest.mark.parametrize("kind", RUN_TYPES)
async def test_a_review_that_is_first_locks_the_answer_it_saw(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    kind: RunType,
    settled: bool,
    action: Action,
) -> None:
    """Scenario: 審核先完成."""
    floor = await add_floor(client, account_db, kind=kind)
    slot, seen = await _submitted(floor)

    sent, refused = await overlapping(
        engine,
        send_review(engine, slot, floor.reviewers[0], seen, settled=settled),
        await floor.sending(slot, label("neutral"), action=action),
        stop_before=REVIEWED,
        then_at=ANNOTATOR_BEGINS,
    )

    assert sent
    is_final = settled and kind == "official_run"
    assert_status(refused, 409, "ANNOTATION_FINALIZED" if is_final else "ANNOTATION_IN_REVIEW")
    assert (await floor.answer(slot))["outputs"] == [label()]
    assert await seen_answer(account_db, slot) == seen
    assert await _reviews(account_db, slot) == (1, settled, 1)


async def test_an_answer_that_is_first_is_not_reviewed_unseen(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 標記員先完成."""
    floor = await add_floor(client, account_db)
    slot, seen = await _submitted(floor)

    changed, sent = await overlapping(
        engine,
        await floor.sending(slot, label("neutral")),
        send_review(engine, slot, floor.reviewers[0], seen),
        stop_before=ANSWERED,
        then_at=REVIEW_BEGINS,
    )

    assert changed.status_code == 200, changed.text
    assert not sent
    answer = await floor.answer(slot)
    assert (answer["outputs"], answer["lock"]) == ([label("neutral")], None)
    assert await _reviews(account_db, slot) == (0, False, 0)


async def _his_own(floor: Floor) -> tuple[uuid.UUID, str, uuid.UUID]:
    """Return a submitted slot whose annotator reviews it as well, with that membership."""
    slot = floor.slots[0]
    await floor.submit(0)
    user_id = await floor.user_of(floor.annotators[0].member)
    own = await add_person(floor.db, floor.ready.id, "reviewer", user_id=user_id)
    await give_unit(floor.db, slot, own.membership_id)
    return slot, await seen_answer(floor.db, slot), own.membership_id


async def test_who_reviews_his_own_answer_does_not_wait_for_himself(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 自己審自己標的那一筆, the review first."""
    floor = await add_floor(client, account_db)
    slot, seen, own = await _his_own(floor)

    sent, refused = await overlapping(
        engine,
        send_review(engine, slot, own, seen),
        await floor.sending(slot, label("neutral")),
        stop_before=REVIEWED,
        then_at=ANNOTATOR_BEGINS,
    )

    assert sent
    assert_status(refused, 409, "ANNOTATION_IN_REVIEW")
    assert await _reviews(account_db, slot) == (1, False, 1)
    assert (await floor.answer(slot))["outputs"] == [label()]


async def test_who_changes_the_answer_he_reviews_does_not_wait_for_himself(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 自己審自己標的那一筆, the answer first.

    An active reviewer may not change what he submitted, so the write that is first is the first
    submission. There is no unit yet when he looks, and nothing of the other window stands.
    """
    floor = await add_floor(client, account_db)
    [slot] = floor.slots
    user_id = await floor.user_of(floor.annotators[0].member)
    own = await add_person(account_db, floor.ready.id, "reviewer", user_id=user_id)

    submitted, sent = await overlapping(
        engine,
        await floor.sending(slot, label()),
        send_review(engine, slot, own.membership_id, "0" * 64),
        stop_before=ANSWERED,
        then_at=REVIEW_BEGINS,
    )

    ok_data(submitted)
    assert not sent
    assert await _reviews(account_db, slot) == (0, False, 0)


async def test_nobody_else_waits_for_a_review(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 別的名額不必等.

    PostgreSQL has to finish both while the review holds its locks. SQLite has one writer at a
    time; there they come after it.
    """
    floor = await add_floor(client, account_db, slots=3, annotators=2)
    slot, seen = await _submitted(floor)
    same_item = await _slot_of(floor, slot, floor.annotators[1])
    own_item = floor.slots[2]
    assert floor.holders[own_item] == floor.holders[slot]

    async def others() -> list[Any]:
        return [await floor.write(each, label("neutral")) for each in (same_item, own_item)]

    sent, answers = await in_order(
        engine,
        send_review(engine, slot, floor.reviewers[0], seen),
        others(),
        stop_before=REVIEWED,
        waits=False,
    )

    assert sent
    assert [each.status_code for each in answers] == [200, 200]


async def _slot_of(floor: Floor, slot: uuid.UUID, annotator: Annotator) -> uuid.UUID:
    """Give the item of a slot to another annotator as well."""
    added = await add_slot_on(floor.db, slot, annotator.member)
    floor.holders[added] = annotator
    return added
