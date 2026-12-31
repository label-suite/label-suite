"""Assigning reviews next to 200,000 others (annotation-review-assignment task 7.1).

What a submission sends does not grow with them, and no statement about one run reads the whole
table. How long it takes is measured on its own and written in ``system-design.md`` §花多少.
"""

import json
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Connection, Engine, event, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import DatabaseSettings
from app.core.db import create_sync_engine
from app.modules.task.service import REVIEW_PROGRESS
from app.modules.task.service.review_backlog import ReviewBacklogService, ReviewRun
from tests.conftest import make_test_database_settings
from tests.support.annotation_list import ok_data
from tests.support.iaa import worker_app
from tests.support.mail import PublishSpy
from tests.support.review_floor import add_floor
from tests.support.review_units import give_unit
from tests.support.review_volume import add_large_reviews

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

UNITS = 200_000
TABLE = "annotation_review_unit"


type Asked = tuple[str, Any]
"""A statement and its values."""


@contextmanager
def _asked() -> Iterator[tuple[list[Asked], list[Asked]]]:
    """Collect every statement about the units: those of requests, and those of the worker."""
    requests: list[Asked] = []
    worker: list[Asked] = []

    def record(conn: Connection, _cursor: Any, statement: str, values: Any, *_: Any) -> None:
        if TABLE in statement and not statement.startswith("INSERT"):
            (requests if conn.dialect.is_async else worker).append((statement, values))

    event.listen(Engine, "before_cursor_execute", record)
    try:
        yield requests, worker
    finally:
        event.remove(Engine, "before_cursor_execute", record)


def _reads_all(conn: Connection, asked: Asked) -> bool:
    """Whether the database would go through every unit there is to answer a statement."""
    statement, values = asked
    try:
        if conn.dialect.name == "sqlite":
            rows = conn.exec_driver_sql(f"EXPLAIN QUERY PLAN {statement}", values)
            steps = [str(row[-1]) for row in rows]
            return any(step.startswith(f"SCAN {TABLE}") and "USING" not in step for step in steps)
        found = conn.exec_driver_sql(f"EXPLAIN (FORMAT JSON) {statement}", values).scalar_one()
    finally:
        conn.rollback()
    plan = json.loads(found) if isinstance(found, str) else found
    return any(
        node.get("Node Type") == "Seq Scan" and node.get("Relation Name") == TABLE
        for node in _nodes(plan[0]["Plan"])
    )


def _nodes(plan: dict[str, Any]) -> Iterator[dict[str, Any]]:
    yield plan
    for each in plan.get("Plans", ()):
        yield from _nodes(each)


async def _none_reads_all(
    engine: AsyncEngine, settings: DatabaseSettings, asked: list[Asked], by_job: list[Asked]
) -> None:
    """Assert it of every statement, each over a connection like the one that sent it."""
    async with engine.connect() as conn:
        for each in asked:
            assert not await conn.run_sync(_reads_all, each), each[0]
    own = create_sync_engine(settings)
    try:
        with own.connect() as sync:
            for each in by_job:
                assert not _reads_all(sync, each), each[0]
    finally:
        own.dispose()


async def test_two_hundred_thousand_other_units_cost_a_run_nothing(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    PublishSpy().install(monkeypatch)
    engine: AsyncEngine = app.state.engine
    counted: list[list[str]] = []
    small = await add_floor(client, account_db, slots=3, pending=[0, 1, 2, None], kind="dry_run")
    with _asked() as (asked, _):
        await small.submit(0)
    counted.append([statement for statement, _ in asked])

    large = await add_floor(client, account_db, name="b", pending=[0, 1, 2])
    await add_large_reviews(account_db, large.work.run_id, UNITS, [*large.reviewers, None])
    if engine.dialect.name != "sqlite":
        await account_db.execute(text("ANALYZE"))
        await account_db.commit()
    request = await small.sending(small.slots[1])
    settings = make_test_database_settings(tmp_path)
    with worker_app(settings) as worker, _asked() as (asked, asked_by_job):
        ok_data(await request)
        counted.append([statement for statement, _ in asked])
        await REVIEW_PROGRESS.counts(account_db, small.ready.id, small.work.run_id, 0)
        await small.set_status(small.reviewers[0], "disabled")
        with worker.worker_database.session() as db:
            await give_unit(account_db, small.prepared[1], None)
            assert ReviewBacklogService(db).clear(ReviewRun(small.ready.id, small.work.run_id)) == 1

    assert counted[0] == counted[1]
    assert (len(set(dict(asked))), len(set(dict(asked_by_job)))) >= (8, 5)
    await _none_reads_all(engine, settings, asked, asked_by_job)


async def test_the_plan_check_finds_a_statement_that_reads_everything(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The check is worth something: a condition no index helps with is found."""
    engine: AsyncEngine = app.state.engine
    del client, account_db

    async with engine.connect() as conn:
        everything = "DELETE FROM annotation_review_unit WHERE settled_at IS NOT NULL"
        assert await conn.run_sync(_reads_all, (everything, ()))
