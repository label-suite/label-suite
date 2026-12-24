"""Clearing the reviews nobody has, outside the request that submits (clarification Q10).

Spec review-assignment "送出只做固定的工作，積欠的另外分".

Every first submission hands one job over after its response, whether anybody can review or not.
The jobs run here as the worker runs them: a message that was really published is taken and done.
"""

import asyncio
import logging
import threading
import uuid
from collections.abc import AsyncIterator, Callable, Iterator
from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.main import create_app
from app.modules.account.models import User
from app.modules.task.models import AnnotationReviewUnit, TaskMembership, TaskRun
from app.modules.task.repository import ReviewHandOutRepository, review_hand_out
from app.modules.task.service.review_backlog import (
    ASSIGN_WAITING_REVIEWS_TASK,
    REVIEW_BACKLOG_LOGGER,
    BacklogLimits,
)
from app.modules.task.work_states import RunType
from tests.conftest import make_test_database_settings, make_test_settings, run_alembic
from tests.support.annotation_list import ok_data
from tests.support.annotation_work import WHEN, add_record
from tests.support.annotation_writes import label
from tests.support.history import add_slot_on
from tests.support.iaa import worker_app
from tests.support.leak_scan import sent_statements
from tests.support.lockout import FakeLoginFailureStore
from tests.support.mail import PublishSpy
from tests.support.publications import close_account
from tests.support.registration import serve
from tests.support.review_backlog import clear_run, daily_pass
from tests.support.review_floor import Floor, add_floor, pile_up

pytestmark = pytest.mark.integration

JIA, YI = range(2)
DAILY = "app.modules.task.tasks.assign_all_waiting_reviews"


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> PublishSpy:
    """Record what is sent to the queue."""
    return PublishSpy().install(monkeypatch)


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


def _asked(sent: PublishSpy) -> list[Any]:
    """Return the arguments of every message of the job that was published."""
    jobs = [
        body for body, how in sent.calls if how["headers"]["task"] == ASSIGN_WAITING_REVIEWS_TASK
    ]
    return [body[0] for body in jobs]


async def _work(worker: LabelSuiteCelery, sent: PublishSpy) -> None:
    """Take every published message and do it, as the worker's process would."""
    messages = _asked(sent)
    sent.calls.clear()
    for args in messages:
        result = await asyncio.to_thread(worker.tasks[ASSIGN_WAITING_REVIEWS_TASK].apply, args=args)
        assert result.successful(), result.traceback


async def _open_account(floor: Floor, place: int) -> None:
    owner = select(TaskMembership.user_id).where(TaskMembership.id == floor.reviewers[place])
    await floor.db.execute(
        update(User).where(User.id == owner.scalar_subquery()).values(is_active=True)
    )
    await floor.db.commit()


# --- 交出去 ---------------------------------------------------------------------------


@pytest.mark.parametrize("reviewers", [2, 0], ids=["with reviewers", "with nobody"])
async def test_every_first_submission_hands_over_one_job(
    client: httpx.AsyncClient, account_db: AsyncSession, sent: PublishSpy, reviewers: int
) -> None:
    floor = await add_floor(client, account_db, reviewers=reviewers, slots=2)

    ok_data(await floor.write(floor.slots[0], action="draft"))
    assert _asked(sent) == []
    await floor.submit(0)

    about = [str(floor.ready.id), str(floor.work.run_id)]
    assert [list(args) for args in _asked(sent)] == [about]
    ok_data(await floor.write(floor.slots[0], label("negative")))
    assert len(_asked(sent)) == 1


async def test_what_waited_goes_out_after_the_next_submission(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    sent: PublishSpy,
    worker: LabelSuiteCelery,
) -> None:
    """[04-02-S426] Scenario: 平台帳號停用的審核員不接新的, (2) and (3)."""
    floor = await add_floor(client, account_db, reviewers=2, pending=[JIA, YI, YI], slots=2)
    for place in (JIA, YI):
        await close_account(account_db, floor.reviewers[place])

    await floor.submit(0)
    await _work(worker, sent)
    assert await floor.given(floor.slots[0]) == [None]
    await _open_account(floor, JIA)
    assert await floor.given(floor.slots[0]) == [None]

    await floor.submit(1)
    # The submission takes care of its own unit; the one that waited is the job's.
    assert await floor.given(*floor.slots) == [None, JIA]
    await _work(worker, sent)
    assert await floor.given(*floor.slots) == [JIA, JIA]
    assert await floor.given(*floor.prepared) == [JIA, YI, YI]


@pytest.mark.parametrize("error", [ConnectionRefusedError, TimeoutError])
async def test_a_queue_that_is_down_leaves_the_submission_stored(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    sent: PublishSpy,
    worker: LabelSuiteCelery,
    caplog: pytest.LogCaptureFixture,
    error: type[Exception],
) -> None:
    """Scenario: 佇列不能用時送出照樣成立."""
    floor = await add_floor(client, account_db, reviewers=1, pending=[None], slots=2)
    sent.error = error("CANARY-broker")

    (data,) = await floor.submit(0)

    assert data["status"] == "submitted"
    assert await floor.given(floor.prepared[0], floor.slots[0]) == [None, JIA]
    said = [each.getMessage() for each in caplog.records if each.name == REVIEW_BACKLOG_LOGGER]
    assert said == [f"reviewBacklog outcome=queue_unavailable excType={error.__name__}"]
    # Nothing is lost: the next submission catches up.
    sent.error = None
    await floor.submit(1)
    await _work(worker, sent)
    assert await floor.given(floor.prepared[0]) == [JIA]


# --- 送出做的工作固定 -----------------------------------------------------------------


def _own(statements: list[str]) -> list[str]:
    """Return the statements without how many values they list."""
    return [each.split(" IN (")[0] for each in statements]


@pytest.mark.parametrize("kind", ["official_run", "dry_run"])
async def test_a_submission_sends_the_same_statements_whoever_can_review(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    sent: PublishSpy,
    kind: RunType,
) -> None:
    """Scenario: 有沒有審核員、有沒有積欠，送出做的事相同."""
    told = {}
    for name, people, waiting in (
        ("nobody", 0, 0),
        ("one", 1, 0),
        ("three", 3, 0),
        ("three and a backlog", 3, 90),
    ):
        floor = await add_floor(
            client,
            account_db,
            kind=kind,
            reviewers=people,
            pending=[None] * waiting,
            name=f"{len(told)}-",
        )
        request = await floor.sending(floor.slots[0])
        with sent_statements(app.state.engine.sync_engine) as statements:
            ok_data(await request)
        told[name] = _own(statements)
        assert (await floor.pending()).get(None, 0) == waiting + (0 if people else 1)

    assert told["nobody"] == told["one"] == told["three"] == told["three and a backlog"]
    assert sum("annotation_review_unit" in each for each in told["nobody"]) >= 3


async def test_a_backlog_of_thousands_does_not_touch_a_submission(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    sent: PublishSpy,
    worker: LabelSuiteCelery,
) -> None:
    """Scenario: 積欠幾千個時送出不受影響.

    It changes one unit and brings back no other; the job hands the rest out in portions.
    """
    waiting = 3_600  # two portions
    floor = await add_floor(client, account_db)
    await pile_up(floor, waiting)
    changed: list[int] = []

    def count(_conn: Any, cursor: Any, statement: str, *_: Any) -> None:
        if statement.lstrip().startswith("UPDATE annotation_review_unit"):
            changed.append(cursor.rowcount)

    request = await floor.sending(floor.slots[0])
    engine = app.state.engine.sync_engine
    event.listen(engine, "after_cursor_execute", count)
    try:
        ok_data(await request)
    finally:
        event.remove(engine, "after_cursor_execute", count)

    assert changed == [1]
    assert (await floor.pending())[None] == waiting
    await _work(worker, sent)
    pending = await floor.pending()
    assert None not in pending
    assert max(pending.values()) - min(pending.values()) <= 1


# --- 工作本身 -------------------------------------------------------------------------


async def test_two_jobs_at_once_give_every_unit_once_and_evenly(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    worker: LabelSuiteCelery,
) -> None:
    """Scenario: 兩件背景工作同時執行.

    The job twice at once, on two real connections: nothing is given twice.
    """
    floor = await add_floor(client, account_db, pending=[None] * 30, slots=0)
    together, given = threading.Barrier(2), []

    def count(_conn: Any, cursor: Any, statement: str, *_: Any) -> None:
        if "annotation_review_unit SET reviewer" in statement:
            given.append(cursor.rowcount)

    def run() -> int:
        together.wait(10)
        return clear_run(worker, floor, BacklogLimits(portion=4))

    event.listen(Engine, "after_cursor_execute", count)
    try:
        done = await asyncio.gather(asyncio.to_thread(run), asyncio.to_thread(run))
    finally:
        event.remove(Engine, "after_cursor_execute", count)

    assert sum(done) == sum(given) == 30
    assert await floor.pending() == dict.fromkeys(floor.reviewers, 10)


async def test_a_job_with_nothing_to_do_ends_without_a_lock(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    floor = await add_floor(client, account_db, reviewers=0, pending=[None], slots=0)
    done = await add_floor(client, account_db, reviewers=1, pending=[JIA], slots=0, name="b")
    for each in (floor, done):
        with sent_statements(Engine) as statements:
            args = (str(each.ready.id), str(each.work.run_id))
            await asyncio.to_thread(worker.tasks[ASSIGN_WAITING_REVIEWS_TASK].apply, args=args)
        assert 0 < len(statements) <= 3
        assert not any(each.startswith("UPDATE") or "FOR NO KEY" in each for each in statements)


async def test_the_daily_work_catches_up_with_every_task(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    worker: LabelSuiteCelery,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 每日工作補上漏掉的.

    What no submission came after; and items of a trial still go to one reviewer.
    """
    official = await add_floor(client, account_db, pending=[None] * 4, slots=0)
    trial = await add_floor(
        client, account_db, kind="dry_run", pending=[None], slots=0, annotators=2, name="b"
    )
    slot = await add_slot_on(account_db, trial.prepared[0], trial.annotators[1].member)
    await add_record(account_db, trial.work, slot, trial.annotators[1].member, "submitted")
    caplog.set_level(logging.INFO, logger=REVIEW_BACKLOG_LOGGER)

    result = await asyncio.to_thread(worker.tasks[DAILY].apply)

    assert result.successful()
    assert await official.given(*official.prepared) == [0, 1, 2, 0]
    assert await trial.given(trial.prepared[0], slot) == [0, 0]
    said = [each.getMessage() for each in caplog.records if each.name == REVIEW_BACKLOG_LOGGER]
    assert "reviewBacklog outcome=done assigned=6" in said


async def test_a_daily_pass_is_bounded_and_the_next_one_goes_on(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    worker: LabelSuiteCelery,
) -> None:
    """Scenario: 每日工作一次做不完時留給下一次.

    The oldest run first; one that nobody can review takes no turn from the others.
    """
    db = account_db
    stuck = await add_floor(client, db, reviewers=0, pending=[None], slots=0, name="s")
    runs = [
        await add_floor(client, db, reviewers=1, pending=[None] * 5, slots=0, name=name)
        for name in ("a", "b", "c")
    ]
    for age, floor in enumerate((stuck, *runs)):
        opened = WHEN - timedelta(days=9 - age)
        await db.execute(
            update(TaskRun).where(TaskRun.id == floor.work.run_id).values(created_at=opened)
        )
    await db.commit()

    async def passed(portions: int, seconds: float = 60.0) -> list[int]:
        limits = BacklogLimits(portion=2, portions_per_pass=portions, pass_seconds=seconds)
        await asyncio.to_thread(daily_pass, worker, limits)
        return [(await floor.pending()).get(None, 0) for floor in (stuck, *runs)]

    # One portion each, the oldest first, and then again.
    assert await passed(4) == [1, 1, 3, 3]
    assert await passed(4) == [1, 0, 0, 1]
    assert await passed(100, seconds=0.0) == [1, 0, 0, 1], "no time left"
    job = worker.tasks[DAILY]
    assert (job.soft_time_limit, job.time_limit) == (270, 300)


async def test_an_old_run_that_refills_does_not_hold_up_a_younger_one(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    worker: LabelSuiteCelery,
) -> None:
    """Scenario: 一直重新積欠的執行不擋住別的.

    The old run has more than a pass can do, again on the next day, and the other is cleared.
    """
    db = account_db
    old = await add_floor(client, db, reviewers=1, pending=[None] * 5, name="o")
    young = await add_floor(client, db, reviewers=1, pending=[None] * 4, slots=0, name="y")
    await db.execute(
        update(TaskRun)
        .where(TaskRun.id == old.work.run_id)
        .values(created_at=WHEN - timedelta(days=9))
    )
    await db.commit()
    limits = BacklogLimits(portion=2, portions_per_pass=2)

    async def left() -> list[int]:
        await asyncio.to_thread(daily_pass, worker, limits)
        return [(await floor.pending()).get(None, 0) for floor in (old, young)]

    assert await left() == [3, 2]
    await pile_up(old, 8)
    assert await left() == [9, 0]


async def test_a_portion_of_a_trial_only_reads_its_own_items(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    worker: LabelSuiteCelery,
) -> None:
    """However many items of the run have reviews already, a portion brings back only its own."""
    db = account_db
    floor = await add_floor(
        client, db, kind="dry_run", reviewers=2, pending=[JIA, YI] * 6, slots=0, annotators=2
    )
    for slot in floor.prepared:
        other = next(each for each in floor.annotators if each is not floor.holders[slot])
        added = await add_slot_on(db, slot, other.member)
        await add_record(db, floor.work, added, other.member, "submitted")
        floor.holders[added] = other
    named: list[int] = []

    def count(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if "annotation_review_unit.reviewed_at" in statement:
            listed = statement.split("dataset_item_id IN")[1].split("ORDER BY")[0]
            named.append(listed.count(","))

    event.listen(Engine, "before_cursor_execute", count)
    try:
        given = await asyncio.to_thread(clear_run, worker, floor, BacklogLimits(portion=5))
    finally:
        event.remove(Engine, "before_cursor_execute", count)

    assert given == 12
    assert [each + 1 for each in named] == [5, 5, 2]
    assert await floor.pending() == dict.fromkeys(floor.reviewers, 12)


async def test_the_reviews_of_more_items_than_one_statement_names_are_all_found(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    floor = await add_floor(
        client, account_db, kind="dry_run", reviewers=2, pending=[JIA, YI, JIA], slots=0
    )
    first, *others = [await floor.item_of(slot) for slot in floor.prepared]
    asked = [first, *(uuid.uuid4() for _ in range(review_hand_out.BATCH)), *others]

    with worker_session(worker) as db:
        found = ReviewHandOutRepository(db).item_reviews(floor.work.run_id, asked)

    jia, yi = floor.reviewers
    assert {(each.item_id, each.reviewer) for each in found} == {
        (first, jia),
        (others[0], yi),
        (others[1], jia),
    }


# --- 工作在網頁行程裡跑的時候 ----------------------------------------------------------


@pytest.fixture
async def lite(tmp_path: Path) -> AsyncIterator[tuple[httpx.AsyncClient, AsyncSession]]:
    """Serve the app with in-process jobs, and yield a session on its database.

    Only the Lite tier may have such jobs, so it is a SQLite of its own in the PostgreSQL round too.
    """
    settings = make_test_settings(tmp_path).model_copy(
        update={"celery_task_always_eager": True, "database_url": None}
    )
    app = create_app(settings)
    app.state.login_failure_store = FakeLoginFailureStore()
    async with serve(app) as http:
        engine: AsyncEngine = app.state.engine
        await run_alembic(engine, "upgrade", "head")
        async with AsyncSession(engine, expire_on_commit=False) as db:
            yield http, db


async def test_in_process_the_job_runs_after_the_response(
    lite: tuple[httpx.AsyncClient, AsyncSession],
) -> None:
    """Scenario: 工作在網頁行程裡執行時也在回應之後.

    The annotator waits for nothing of it: the whole response is out before it begins.
    """
    http, db = lite
    order: list[str] = []
    transport = http._transport
    assert isinstance(transport, httpx.ASGITransport)
    served: Callable[..., Any] = transport.app

    async def watched(scope: Any, receive: Any, send: Any) -> None:
        async def tell(message: Any) -> None:
            await send(message)
            if message["type"] == "http.response.body" and not message.get("more_body"):
                order.append("answered")

        await served(scope, receive, tell)

    floor = await add_floor(http, db, reviewers=1, pending=[None], slots=1)
    request = await floor.sending(floor.slots[0])
    transport.app = watched

    def begun(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if statement.startswith("UPDATE task_run "):
            order.append("job")

    event.listen(Engine, "before_cursor_execute", begun)
    try:
        ok_data(await request)
    finally:
        event.remove(Engine, "before_cursor_execute", begun)
        transport.app = served

    assert order == ["answered", "job"]
    assert await floor.given(floor.prepared[0], floor.slots[0]) == [JIA, JIA]
    units = await db.scalar(select(func.count()).select_from(AnnotationReviewUnit))
    assert units == 2
