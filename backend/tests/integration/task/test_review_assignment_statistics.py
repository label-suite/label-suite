"""Assigning reviews in a run PostgreSQL knows nothing of yet (annotation-review-assignment 7.1).

It counts the rows of a table again only after about a tenth of it has changed, so beside much
older data every new run is unknown for a while, and each step of a plan is taken for one row. A
statement is safe only when its keys bound every step, whatever is assumed. The rows it really
goes through are counted here, by the database itself: each statement is run once more under
``EXPLAIN ANALYZE`` just before it is sent, and that is taken back.
"""

import asyncio
import json
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Connection, Engine, event, text, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import DatabaseSettings
from app.modules.task.models import AnnotationReviewUnit
from app.modules.task.repository import ReviewUnitRepository, review_units
from app.modules.task.service import REVIEW_PROGRESS
from app.modules.task.service.review_backlog import ASSIGN_WAITING_REVIEWS_TASK
from app.modules.task.service.review_facts import find_unit
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.support.annotation_list import ok_data
from tests.support.annotation_volume import add_large_run, add_large_task
from tests.support.iaa import worker_app
from tests.support.large_records import add_large_records
from tests.support.mail import PublishSpy
from tests.support.review_floor import Floor, add_floor
from tests.support.review_volume import add_large_reviews

pytestmark = pytest.mark.integration

TABLES = (
    "annotation_review_unit",
    "task_annotation_assignment",
    "task_run_item",
    "annotation_record",
)
"""What the statements about reviews go through; every row of the new run is in them once."""
OLDER, OLDER_UNITS = 5_000, 80_000
"""Items of the older run and its reviews: so many that a pass through all is never the best."""
JIA, YI, BING = range(3)
ITEMS = 300
PENDING = 200
UNITS = ITEMS + PENDING + 40
"""What is pending: the first slot of 240 items and the second one of all 300."""
LIMIT = 10 * UNITS
"""Rows one statement may go through: a few for each of the run's units, and no pair of them."""


def _rows(node: dict[str, Any]) -> int:
    """Return how many rows a plan went through, with those it looked at and left out."""
    here = max(1, node["Actual Rows"]) + sum(
        node.get(f"Rows Removed by {why}", 0) for why in ("Filter", "Join Filter", "Index Recheck")
    )
    return int(here * node["Actual Loops"]) + sum(_rows(each) for each in node.get("Plans", ()))


@contextmanager
def _counted() -> Iterator[dict[str, int]]:
    """Yield how many rows each statement about the units goes through, by its text."""
    found: dict[str, int] = {}
    explaining = False

    def explain(conn: Connection, _cursor: Any, statement: str, values: Any, *_: Any) -> None:
        nonlocal explaining
        if explaining or TABLES[0] not in statement:
            return
        explaining = True
        try:
            conn.exec_driver_sql("SAVEPOINT counted")
            plan = conn.exec_driver_sql(f"EXPLAIN (ANALYZE, FORMAT JSON) {statement}", values)
            read = plan.scalar_one()
            conn.exec_driver_sql("ROLLBACK TO SAVEPOINT counted")
        finally:
            explaining = False
        tree = json.loads(read) if isinstance(read, str) else read
        found[statement] = max(_rows(tree[0]["Plan"]), found.get(statement, 0))

    event.listen(Engine, "before_cursor_execute", explain)
    try:
        yield found
    finally:
        event.remove(Engine, "before_cursor_execute", explain)


@pytest.fixture
async def floor(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[Floor]:
    """Yield a trial of 300 items that came after the tables, full of older data, were counted."""
    engine: AsyncEngine = app.state.engine
    if engine.dialect.name == "sqlite":
        pytest.skip("SQLite keeps no such statistics")
    PublishSpy().install(monkeypatch)
    author = await add_user(account_db, email="older@example.com", plain=None)
    older = await add_large_task(account_db, author.id, items=OLDER, searchable=False)
    run_id = await add_large_run(account_db, older, per_item=1, records=False)
    await _each_table(account_db, "ANALYZE {}")
    await add_large_records(account_db, run_id)
    await add_large_reviews(account_db, run_id, OLDER_UNITS, [older.member_id, None])
    await _each_table(account_db, "ALTER TABLE {} SET (autovacuum_enabled = false)")
    try:
        await _each_table(account_db, "ANALYZE {}")
        young = await add_floor(
            client,
            account_db,
            kind="dry_run",
            pending=[JIA] * PENDING + [YI] * 20 + [BING] * 20,
            slots=ITEMS - PENDING - 40,
            rows=ITEMS + 1,
            declared=ITEMS + 1,
        )
        await add_large_reviews(account_db, young.work.run_id, ITEMS, young.reviewers)
        yield young
    finally:
        await account_db.rollback()
        await _each_table(account_db, "ALTER TABLE {} RESET (autovacuum_enabled)")


async def _each_table(db: AsyncSession, statement: str) -> None:
    for name in TABLES:
        await db.execute(text(statement.format(name)))
    await db.commit()


async def _hand_out_by_job(floor: Floor, settings: DatabaseSettings) -> None:
    """Take every pending unit of the run from its reviewer and run the job once."""
    unit = AnnotationReviewUnit
    await floor.db.execute(
        update(unit)
        .where(unit.run_id == floor.work.run_id)
        .values(reviewer_membership_id=None)
        .execution_options(synchronize_session=False)
    )
    await floor.db.commit()
    args = (str(floor.ready.id), str(floor.work.run_id))
    with worker_app(settings) as worker:
        job = worker.tasks[ASSIGN_WAITING_REVIEWS_TASK]
        assert (await asyncio.to_thread(job.apply, args=args)).successful()


async def _read_units(floor: Floor, engine: AsyncEngine) -> None:
    """Read the one list of the units, one of them, the totals and what each reviewer has."""
    task_id, run_id = floor.ready.id, floor.work.run_id
    async with AsyncSession(engine) as db:
        rows = (await db.execute(review_units(task_id, run_id))).all()
        assert await find_unit(db, task_id, floor.prepared[0]) is not None
        state = await REVIEW_PROGRESS.counts(db, task_id, run_id, 0)
        loads = await ReviewUnitRepository(db).loads(task_id, floor.reviewers)
        assert await ReviewUnitRepository(db).unassigned_count(task_id) == 0
    assert len(rows) == PENDING + 41, "a unit is listed with its annotation only"
    assert state.pending_review == sum(load.pending for load in loads.values()) == UNITS + 1


async def test_no_statement_goes_through_more_than_a_few_rows_for_each_unit(
    floor: Floor, app: FastAPI, tmp_path: Path
) -> None:
    """Scenario: 資料庫還沒有統計過的回合，停用與送出一樣快."""
    request = await floor.sending(floor.slots[0])

    with _counted() as submitting:
        ok_data(await request)
    with _counted() as reading:
        await _read_units(floor, app.state.engine)
    with _counted() as disabling:
        assert (await floor.set_status(floor.reviewers[JIA], "disabled")).is_success
    given = await floor.pending()
    with _counted() as job:
        await _hand_out_by_job(floor, make_test_database_settings(tmp_path))

    actions = {"submit": submitting, "read": reading, "disable": disabling, "job": job}
    too_many = {
        (action, statement): rows
        for action, counted in actions.items()
        for statement, rows in counted.items()
        if rows > LIMIT
    }
    assert too_many == {}
    assert min(len(counted) for counted in actions.values()) >= 4
    for pending in (given, await floor.pending()):
        assert floor.reviewers[JIA] not in pending
        assert None not in pending
        assert sum(pending.values()) == UNITS + 1
