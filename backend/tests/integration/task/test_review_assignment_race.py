"""Whatever happens to the reviews at the same time (spec review-assignment "同時發生時不留下該分而
沒分的單位也不互相卡住"; design D4).

Two real connections, both orders. On PostgreSQL the first action is stopped inside its transaction
with its locks taken; whatever takes longer than ``WAIT_SECONDS`` counts as a deadlock. On SQLite
the pairs run one after the other, because it has one writer at a time; the two tests that need no
order run there with a thread per connection. Saving a draft (#1228) and sending a review (#1229)
have no endpoint yet, so they are done here with the locks those will take.
"""

import asyncio
import uuid
from collections import Counter
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Literal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.task.models import (
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskMembership,
    TaskReviewerRosterMember,
)
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.service.review_facts import lock_unit
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.annotation_list import ok_data
from tests.support.overlap import in_order
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import add_review_draft, give_unit
from tests.support.task_lock import WAIT_SECONDS, touch

pytestmark = pytest.mark.integration

JIA, YI = range(2)
NEW_UNIT = "INSERT INTO annotation_review_unit"
"""A submission stands here with the run locked."""
WAITING = "SELECT annotation_review_unit.assignment_id, task_annotation_assignment.dataset_item_id"
"""A change of a member stands here with the run locked and the units taken off who left."""
LOCK_UNIT = "UPDATE annotation_review_unit SET review_version="
NEW_DRAFT = "INSERT INTO annotation_review_draft"
AT = datetime(2026, 12, 24, 9, 0, tzinfo=UTC)

type Change = Literal["disabled", "removed", "joined", "enabled"]
CHANGES: tuple[Change, ...] = ("disabled", "removed", "joined", "enabled")


@pytest.fixture
def engine(app: FastAPI, client: httpx.AsyncClient) -> AsyncEngine:
    """Return the engine the app serves its requests with, once ``client`` has started it."""
    found: AsyncEngine = app.state.engine
    return found


async def _nothing_is_left_behind(floor: Floor) -> None:
    """Whoever left has nothing pending, and nothing waits while somebody can review."""
    await floor.db.commit()
    member = TaskMembership
    active = set(
        await floor.db.scalars(
            select(member.id).where(
                member.task_id == floor.ready.id,
                member.task_role == "reviewer",
                member.membership_status == "active",
            )
        )
    )
    pending = await floor.pending()
    assert set(pending) <= active, "a review waits for somebody who left, or for nobody"


# --- 送出與名冊變動 -------------------------------------------------------------------


@pytest.mark.parametrize("change", CHANGES)
@pytest.mark.parametrize("sent_first", [True, False], ids=["sent first", "changed first"])
async def test_a_submission_and_a_change_of_the_reviewers(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    change: Change,
    sent_first: bool,
) -> None:
    """Scenario: 送出和名冊變動同時發生."""
    leaves = change in ("disabled", "removed")
    floor = await add_floor(
        client, account_db, reviewers=2 if leaves else 1, pending=[YI, YI] if leaves else [None]
    )
    jia = floor.reviewers[JIA]
    if not leaves:
        assert (await floor.set_status(jia, "disabled")).is_success
    user = await add_user(account_db, email="new@example.com")
    sending = await floor.sending(floor.slots[0])
    changing = {
        "disabled": lambda: floor.set_status(jia, "disabled"),
        "removed": lambda: floor.remove(jia),
        "joined": lambda: floor.join(user.id),
        "enabled": lambda: floor.set_status(jia, "active"),
    }[change]()

    if sent_first:
        sent, changed = await in_order(engine, sending, changing, stop_before=NEW_UNIT)
    else:
        changed, sent = await in_order(engine, changing, sending, stop_before=WAITING)

    ok_data(sent)
    assert not isinstance(changed, httpx.Response) or changed.is_success
    await _nothing_is_left_behind(floor)
    assert sum((await floor.pending()).values()) == len(floor.prepared) + 1


async def test_two_reviewers_who_leave_at_once(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 送出和名冊變動同時發生, the last pair; the third one gets it all."""
    floor = await add_floor(client, account_db, pending=[JIA, YI, JIA, YI], slots=0)
    first, second = (floor.set_status(floor.reviewers[each], "disabled") for each in (JIA, YI))

    told = await in_order(engine, first, second, stop_before=WAITING)

    assert all(each.is_success for each in told)
    assert await floor.pending() == {floor.reviewers[2]: 4}


# --- 送出與送出 -----------------------------------------------------------------------


async def test_a_reviewer_who_submits_does_not_block_what_is_given_to_them(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 審核員自己也在送出時不會互相卡住.

    The one who submits holds their reviewer membership and waits for the run; the other holds the
    run and makes a unit theirs, which looks at that membership's key.
    """
    db = account_db
    floor = await add_floor(client, db, reviewers=0, slots=2, annotators=2)
    own = await add_membership(
        db,
        task_id=floor.ready.id,
        user_id=await floor.user_of(floor.annotators[1].member),
        task_role="reviewer",
    )
    db.add(
        TaskReviewerRosterMember(
            task_id=floor.ready.id, reviewer_membership_id=own.id, can_arbitrate=False, sort_order=0
        )
    )
    await db.commit()
    others, theirs = [await floor.sending(slot) for slot in floor.slots]

    told = await in_order(engine, others, theirs, stop_before=NEW_UNIT)

    for each in told:
        ok_data(each)
    assert await floor.pending() == {own.id: 2}


async def test_the_submissions_of_another_task_do_not_wait(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 別的任務的送出不必等."""
    floors = [await add_floor(client, account_db, name=name) for name in ("one-", "two-")]
    first, second = [await floor.sending(floor.slots[0]) for floor in floors]

    told = await in_order(engine, first, second, stop_before=NEW_UNIT, waits=False)

    for each in told:
        ok_data(each)


async def test_many_submissions_at_once_are_shared_out_evenly(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 很多人同時送出仍然平均; nobody decides the order here."""
    floor = await add_floor(client, account_db, slots=20, annotators=20)
    requests = [await floor.sending(slot) for slot in floor.slots]

    async with asyncio.timeout(6 * WAIT_SECONDS):
        told = await asyncio.gather(*requests)

    for each in told:
        ok_data(each)
    shares = Counter((await floor.units()).values())
    assert sorted(shares.values()) == [6, 7, 7]
    assert set(shares) == set(floor.reviewers)


# --- 草稿與送出審核 -------------------------------------------------------------------


async def _still_theirs(db: AsyncSession, floor: Floor) -> bool:
    """Lock the first prepared unit and return whether it is JIA's to review."""
    unit = await lock_unit(db, floor.ready.id, floor.prepared[0])
    assert unit is not None
    return unit.reviewer_membership_id == floor.reviewers[JIA] and unit.state == "pending"


async def _save_draft(engine: AsyncEngine, floor: Floor) -> bool:
    """Save JIA's first draft on the first prepared unit as #1228 will; return whether it was."""
    async with async_sessionmaker(engine)() as db:
        if not await _still_theirs(db, floor):
            return False
        db.add(
            AnnotationReviewDraft(
                task_id=floor.ready.id,
                run_id=floor.work.run_id,
                assignment_id=floor.prepared[0],
                reviewer_membership_id=floor.reviewers[JIA],
                decision_payload={"outputs": []},
                version=1,
            )
        )
        await db.commit()
    return True


async def _send_review(engine: AsyncEngine, floor: Floor) -> bool:
    """Send JIA's review as #1229 will: task, own membership, slot, unit; return whether it was."""
    member, slot, unit = TaskMembership, TaskAnnotationAssignment, AnnotationReviewUnit
    async with async_sessionmaker(engine)() as db:
        await db.execute(touch(floor.ready.id))
        status = await db.scalar(
            select(member.membership_status)
            .where(member.id == floor.reviewers[JIA])
            .with_for_update(key_share=True)
        )
        if status != "active":
            return False
        await db.execute(select(slot.id).where(slot.id == floor.prepared[0]).with_for_update())
        if not await _still_theirs(db, floor):
            return False
        await db.execute(
            update(unit)
            .where(unit.assignment_id == floor.prepared[0])
            .values(review_version=1, reviewed_at=AT)
        )
        await db.commit()
    return True


async def _valid_drafts(floor: Floor) -> list[uuid.UUID]:
    """Return whose the drafts are that can still be restored."""
    await floor.db.commit()
    draft = AnnotationReviewDraft
    return list(
        await floor.db.scalars(
            select(draft.reviewer_membership_id).where(draft.invalidated_at.is_(None))
        )
    )


@pytest.mark.parametrize("saved_first", [True, False], ids=["saved first", "left first"])
async def test_a_draft_that_is_saved_while_its_reviewer_leaves(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, saved_first: bool
) -> None:
    """Scenario: 停用和存決策草稿同時發生."""
    floor = await add_floor(client, account_db, pending=[JIA], slots=0)
    save, leave = _save_draft(engine, floor), floor.set_status(floor.reviewers[JIA], "disabled")

    if saved_first:
        saved, left = await in_order(engine, save, leave, stop_before=NEW_DRAFT)
    else:
        left, saved = await in_order(engine, leave, save, stop_before=WAITING)

    assert (left.is_success, saved) == (True, saved_first), left.text
    assert await floor.given(floor.prepared[0]) == [YI]
    assert await _valid_drafts(floor) == []


@pytest.mark.parametrize("sent_first", [True, False], ids=["sent first", "left first"])
async def test_a_review_that_is_sent_while_its_reviewer_leaves(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, sent_first: bool
) -> None:
    """The pair of system-design §每一對先後 that both lock the task for."""
    floor = await add_floor(client, account_db, pending=[JIA], slots=0)
    send, leave = _send_review(engine, floor), floor.set_status(floor.reviewers[JIA], "disabled")

    if sent_first:
        sent, left = await in_order(engine, send, leave, stop_before=LOCK_UNIT)
    else:
        left, sent = await in_order(engine, leave, send, stop_before=WAITING)

    assert (left.is_success, sent) == (True, sent_first), left.text
    assert await floor.given(floor.prepared[0]) == [JIA if sent_first else YI]


@pytest.mark.parametrize("saved_first", [True, False], ids=["saved first", "sent first"])
async def test_a_first_draft_and_the_review_of_the_same_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, saved_first: bool
) -> None:
    """Scenario: 第一份草稿和送出審核同時發生; the review has the slot and is to lock the unit.

    A draft that pointed at the slot would wait for the review, which waits for the draft.
    """
    floor = await add_floor(client, account_db, pending=[JIA], slots=0)
    save, send = _save_draft(engine, floor), _send_review(engine, floor)

    if saved_first:
        saved, sent = await in_order(engine, save, send, stop_before=NEW_DRAFT)
    else:
        sent, saved = await in_order(engine, send, save, stop_before=LOCK_UNIT, waits=False)

    # Before the review has the unit, the draft still comes first.
    in_a_row = not saved_first and engine.dialect.name == "sqlite"
    assert (sent, saved) == (True, not in_a_row)


@asynccontextmanager
async def _window(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with async_sessionmaker(engine)() as db:
        yield db
        await db.commit()


async def test_two_windows_change_one_unit_one_after_the_other(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 兩個視窗同時動同一個單位, on both databases with two real connections."""
    floor = await add_floor(client, account_db, reviewers=1, pending=[JIA], slots=0)
    await give_unit(account_db, floor.prepared[0], floor.reviewers[JIA])
    draft_id = await add_review_draft(account_db, floor.prepared[0], floor.reviewers[JIA])
    draft, read, both = AnnotationReviewDraft, [], asyncio.Event()

    async def change() -> None:
        async with _window(engine) as db:
            assert await _still_theirs(db, floor)
            version = await db.scalar(select(draft.version).where(draft.id == draft_id))
            assert version is not None
            read.append(version)
            if len(read) == 2:
                both.set()
            # A lock that holds nobody back lets the other one read here too, before this writes.
            try:
                await asyncio.wait_for(both.wait(), 0.5)
            except TimeoutError:
                pass
            await db.execute(update(draft).where(draft.id == draft_id).values(version=version + 1))

    async with asyncio.timeout(3 * WAIT_SECONDS):
        await asyncio.gather(change(), change())

    await account_db.commit()
    assert read == [1, 2]
    assert await account_db.scalar(select(draft.version).where(draft.id == draft_id)) == 3
