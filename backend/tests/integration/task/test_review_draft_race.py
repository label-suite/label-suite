"""Saving decisions while somebody else acts on the same unit (design D2, D3).

Covers "兩個視窗不互相覆寫" of the spec review-draft, and "拒絕不必等別人的寫入" and
"檢查之後才被指派標記" of review-workspace-access.

Every pair is two real connections on both databases; SQLite keeps its file on the disk. One of the
two is stopped at a statement, with its locks taken, and nothing sleeps: the other one has either
come to the lock or to its end before the first goes on. What takes longer than ``WAIT_SECONDS``
is a deadlock.
"""

import asyncio
import uuid
from collections.abc import AsyncIterator, Coroutine
from contextlib import asynccontextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.clock import utc_now
from app.modules.task.models import AnnotationReviewUnit
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.repository import ReviewDraftRepository
from app.modules.task.service.review_facts import lock_unit
from tests.support.annotation_writes import label
from tests.support.pause import Pause
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import give_unit
from tests.support.review_workspace import NOBODYS_UNIT, Reviewer, as_reviewer, decision
from tests.support.task_authz import assert_status
from tests.support.task_lock import WAIT_SECONDS, until_one_waits

pytestmark = pytest.mark.integration

JIA, YI = range(2)
LOCK = "UPDATE annotation_review_unit SET review_version="
"""The first statement of the transaction that writes a draft."""
FIRST = "INSERT INTO annotation_review_draft"
LATER = "UPDATE annotation_review_draft SET decision_payload="
HANDED_OVER = "UPDATE annotation_review_draft SET invalidated_at="
"""A change of the members stands here with the units taken off who leaves."""
ANSWERED = "INSERT INTO annotation_history_event"
"""A submission stands here with the slot and the record written."""


@pytest.fixture
def engine(app: FastAPI, client: httpx.AsyncClient) -> AsyncEngine:
    """Return the engine the app serves its requests with, once ``client`` has started it."""
    found: AsyncEngine = app.state.engine
    return found


async def _floor(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Floor, Reviewer]:
    """Return one submitted unit of the first of two reviewers."""
    floor = await add_floor(client, db, reviewers=2, slots=1, kind="dry_run")
    [slot] = floor.slots
    assert (await floor.write(slot, label())).status_code == 200
    await give_unit(db, slot, floor.reviewers[JIA])
    return floor, await as_reviewer(client, floor, floor.reviewers[JIA])


async def _drafts(db: AsyncSession) -> list[tuple[str, bool]]:
    """Return the reason in each draft and whether the draft is valid."""
    await db.rollback()
    draft = AnnotationReviewDraft
    rows = await db.execute(select(draft.decision_payload, draft.invalidated_at))
    return [(payload["decisions"][0]["reason"], at is None) for payload, at in rows.tuples()]


class _Arrival:
    """Tells when a statement is sent, once it is ``armed``.

    It listens from before anybody is stopped until everybody has ended: a listener must not be
    added or taken away while a statement stands in the middle of them.
    """

    def __init__(self, engine: Engine, statement: str, *, armed: bool) -> None:
        self.came, self.armed = asyncio.Event(), armed
        self._engine, self._statement = engine, statement
        self._loop = asyncio.get_running_loop()

    def _watch(self, _conn: Any, _cursor: Any, sent: str, *_: Any) -> None:
        if self.armed and " ".join(sent.split()).startswith(self._statement):
            self._loop.call_soon_threadsafe(self.came.set)

    def __enter__(self) -> "_Arrival":
        event.listen(self._engine, "before_cursor_execute", self._watch)
        return self

    def __exit__(self, *_: object) -> None:
        event.remove(self._engine, "before_cursor_execute", self._watch)


async def _overlapping[A, B](
    engine: AsyncEngine,
    first: Coroutine[Any, Any, A],
    second: Coroutine[Any, Any, B],
    *,
    stop_before: str,
    then_at: str,
) -> tuple[A, B]:
    """Stop ``first`` with its locks taken until ``second`` waits for them; return both answers.

    Args:
        engine: The engine of the app.
        first: What gets the unit; not started.
        second: What has to wait for it; not started.
        stop_before: What ``first`` stops before.
        then_at: The statement ``second`` waits with. SQLite does not say who waits, so there it
            counts that the statement was sent.
    """
    async with asyncio.timeout(3 * WAIT_SECONDS):
        arrival = _Arrival(engine.sync_engine, then_at, armed=False)
        with arrival, Pause(engine.sync_engine, stop_before) as pause:
            leading = asyncio.create_task(first)
            await pause.reached.wait()
            arrival.armed = True
            following = asyncio.create_task(second)
            try:
                await arrival.came.wait()
                if engine.dialect.name != "sqlite":
                    await until_one_waits(engine)
                assert not following.done()
            finally:
                pause.go_on.set()
            return await leading, await following


def _says(reason: str) -> dict[str, Any]:
    return decision(chosen="modify", reason=reason)


# --- 兩個視窗 ---------------------------------------------------------------------------


@pytest.mark.parametrize("which", ["the first draft", "an old revision"])
async def test_of_two_windows_that_save_at_once_exactly_one_does(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, which: str
) -> None:
    """Scenario: 兩條連線同時存."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    revision, stop = "none", FIRST
    if which == "an old revision":
        saved = await jia.save(unit, _says("before"), revision=revision)
        revision, stop = saved.json()["data"]["revision"], LATER

    won, lost = await _overlapping(
        engine,
        jia.save(unit, _says("CANARY-one"), revision=revision),
        jia.save(unit, _says("two"), revision=revision),
        stop_before=stop,
        then_at=LOCK,
    )

    assert won.status_code == 200, won.text
    assert_status(lost, 409, "REVIEW_DRAFT_CONFLICT")
    assert "CANARY" not in lost.text
    assert await _drafts(account_db) == [("CANARY-one", True)]


# --- 換人 -------------------------------------------------------------------------------


async def test_a_reviewer_who_is_disabled_while_he_saves_leaves_no_valid_draft(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots

    saved, left = await _overlapping(
        engine,
        jia.save(unit, _says("old"), revision="none"),
        floor.set_status(jia.member, "disabled"),
        stop_before=FIRST,
        then_at="UPDATE",
    )

    assert (saved.status_code, left.status_code) == (200, 200)
    assert await floor.given(unit) == [YI]
    assert await _drafts(account_db) == [("old", False)]


async def test_a_save_that_waits_for_the_change_of_its_reviewer_writes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """He could review it when he was first asked about, and cannot once he has the lock."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots

    left, saved = await _overlapping(
        engine,
        floor.set_status(jia.member, "disabled"),
        jia.save(unit, _says("late"), revision="none"),
        stop_before=HANDED_OVER,
        then_at=LOCK,
    )

    assert left.status_code == 200, left.text
    assert_status(saved, 404, "NOT_FOUND")
    assert await _drafts(account_db) == []


@asynccontextmanager
async def _holding(engine: AsyncEngine, floor: Floor) -> AsyncIterator[AsyncSession]:
    """Hold the unit in a transaction of somebody else, which is committed at the end."""
    async with async_sessionmaker(engine)() as other:
        assert await lock_unit(other, floor.ready.id, floor.slots[0]) is not None
        yield other
        await other.commit()


async def _waiting_save(
    engine: AsyncEngine, jia: Reviewer, unit: uuid.UUID
) -> asyncio.Task[httpx.Response]:
    """Start a save and return it once it waits for the unit."""
    async with asyncio.timeout(WAIT_SECONDS):
        with _Arrival(engine.sync_engine, LOCK, armed=True) as arrival:
            saving = asyncio.create_task(jia.save(unit, _says("late"), revision="none"))
            await arrival.came.wait()
        if engine.dialect.name != "sqlite":
            await until_one_waits(engine)
    assert not saving.done()
    return saving


async def test_a_unit_that_goes_to_somebody_else_meanwhile_takes_no_draft(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """He is still a reviewer, so he is told that the unit is not his to review."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots

    async with _holding(engine, floor) as other:
        saving = await _waiting_save(engine, jia, unit)
        await other.execute(
            update(AnnotationReviewUnit).values(reviewer_membership_id=floor.reviewers[YI])
        )

    assert_status(await saving, 409, "REVIEW_UNIT_NOT_REVIEWABLE")
    assert await _drafts(account_db) == []


# --- 送出審核（#1229 的替身） -----------------------------------------------------------


async def _send(other: AsyncSession, floor: Floor) -> None:
    """Leave what sending a review will, for whoever holds the unit."""
    now = utc_now()
    await other.execute(update(AnnotationReviewUnit).values(review_version=1, reviewed_at=now))
    drafts = ReviewDraftRepository(other)
    await drafts.invalidate(floor.reviewers[JIA], [floor.slots[0]], now)


async def test_a_first_draft_that_waits_for_the_review_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    floor, jia = await _floor(client, account_db)

    async with _holding(engine, floor) as other:
        saving = await _waiting_save(engine, jia, floor.slots[0])
        await _send(other, floor)

    assert_status(await saving, 409, "REVIEW_UNIT_NOT_REVIEWABLE")
    assert await _drafts(account_db) == []


async def test_a_review_that_waits_for_the_first_draft_ends_it(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    floor, jia = await _floor(client, account_db)

    async def send() -> None:
        async with _holding(engine, floor) as other:
            await _send(other, floor)

    saved, _ = await _overlapping(
        engine,
        jia.save(floor.slots[0], _says("sent"), revision="none"),
        send(),
        stop_before=FIRST,
        then_at=LOCK,
    )

    assert saved.status_code == 200, saved.text
    assert await _drafts(account_db) == [("sent", False)]


# --- 標記員送出 -------------------------------------------------------------------------


@pytest.mark.parametrize("submitted_first", [True, False], ids=["submitted first", "saved first"])
async def test_an_annotator_and_a_reviewer_do_not_wait_for_each_other(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    submitted_first: bool,
) -> None:
    """標記員送出不等存草稿: the second one ends while the first still has its locks.

    SQLite has one writer for the whole file, so there it only has to end well.
    """
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    submitting = await floor.sending(unit, label("negative"))
    saving = jia.save(unit, _says("kept"), revision="none")
    first, second, stop = (
        (submitting, saving, ANSWERED) if submitted_first else (saving, submitting, FIRST)
    )

    async with asyncio.timeout(3 * WAIT_SECONDS):
        with Pause(engine.sync_engine, stop) as pause:
            leading = asyncio.create_task(first)
            await pause.reached.wait()
            following = asyncio.create_task(second)
            if engine.dialect.name != "sqlite":
                await asyncio.wait_for(asyncio.shield(following), WAIT_SECONDS)
            pause.go_on.set()
            told = await leading, await following

    assert [each.status_code for each in told] == [200, 200]
    assert await _drafts(account_db) == [("kept", True)]


# --- 拒絕不必等 -------------------------------------------------------------------------


async def test_nobody_who_is_refused_waits_for_whoever_has_the_unit(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 拒絕不必等別人的寫入: all are answered before the other transaction ends."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    yi = await as_reviewer(client, floor, floor.reviewers[YI])
    others: list[tuple[Reviewer, uuid.UUID, int, str]] = [
        (yi, unit, 409, "REVIEW_UNIT_NOT_REVIEWABLE"),
        (jia, NOBODYS_UNIT, 404, "NOT_FOUND"),
    ]

    async with _holding(engine, floor) as other:
        for who, which, status, code in others:
            refused = await asyncio.wait_for(
                who.save(which, _says("x"), revision="none"), WAIT_SECONDS
            )
            assert_status(refused, status, code)
        assert other.in_transaction()
    await jia.owes(unit)
    async with _holding(engine, floor) as other:
        refused = await asyncio.wait_for(jia.save(unit, _says("x"), revision="none"), WAIT_SECONDS)
        assert_status(refused, 409, "REVIEW_OWN_ITEM_PENDING")
        assert other.in_transaction()

    assert await _drafts(account_db) == []


async def test_an_item_that_is_given_to_him_between_the_two_looks_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine
) -> None:
    """Scenario: 檢查之後才被指派標記: he passed the first look, and the lock comes next."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots

    async with asyncio.timeout(3 * WAIT_SECONDS):
        with Pause(engine.sync_engine, LOCK) as pause:
            saving = asyncio.create_task(jia.save(unit, _says("late"), revision="none"))
            await pause.reached.wait()
            try:
                await jia.owes(unit)
            finally:
                pause.go_on.set()
            refused = await saving

    assert_status(refused, 409, "REVIEW_OWN_ITEM_PENDING")
    assert await _drafts(account_db) == []
