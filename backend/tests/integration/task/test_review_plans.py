"""No statement of a reviewer's workspace has to go through a whole table (design D9).

How long they take in a run of 200,000 items is measured by ``test_review_volume.py``. Here every
statement of the five operations is explained in a small database, which already shows whether an
index can serve it: SQLite chooses by the shape of the statement, and PostgreSQL is told to avoid
reading a table from end to end, so that it only does where it has no other way.
"""

import json
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Connection, Engine, event, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.annotation_writes import label
from tests.support.review_floor import add_floor
from tests.support.review_units import give_unit, review_unit
from tests.support.review_workspace import Reviewer, as_reviewer, decision

pytestmark = pytest.mark.integration

LARGE = frozenset(
    {
        "annotation_record",
        "annotation_review_draft",
        "annotation_review_unit",
        "dataset_item",
        "task_annotation_assignment",
        "task_annotation_exclusion",
        "task_item_search_text",
        "task_run_item",
    }
)
"""The tables that grow with the items and the annotations."""

type Asked = tuple[str, Any]
"""A statement and its values."""


@contextmanager
def _asked(engine: Engine) -> Iterator[list[Asked]]:
    seen: list[Asked] = []

    def record(_conn: Any, _cursor: Any, statement: str, values: Any, *_: Any) -> None:
        if statement.startswith(("SELECT", "UPDATE")):
            seen.append((statement, values))

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)


def _whole_tables(conn: Connection, asked: Asked) -> set[str]:
    """Return the large tables the database would read from end to end for a statement."""
    statement, values = asked
    try:
        if conn.dialect.name == "sqlite":
            rows = conn.exec_driver_sql(f"EXPLAIN QUERY PLAN {statement}", values)
            steps = [str(row[-1]).split() for row in rows]
            return {step[1] for step in steps if step[0] == "SCAN" and "USING" not in step} & LARGE
        conn.execute(text("SET LOCAL enable_seqscan = off"))
        found = conn.exec_driver_sql(f"EXPLAIN (FORMAT JSON) {statement}", values).scalar_one()
    finally:
        conn.rollback()
    plan = json.loads(found) if isinstance(found, str) else found
    return set(_scanned(plan[0]["Plan"])) & LARGE


def _scanned(plan: dict[str, Any]) -> Iterator[str]:
    if plan.get("Node Type") == "Seq Scan":
        yield plan["Relation Name"]
    for each in plan.get("Plans", ()):
        yield from _scanned(each)


async def _use_everything(who: Reviewer, unit: object, item: object, annotator: object) -> None:
    await who.frame()
    await who.frame(item, annotator)
    await who.column()
    await who.unit(unit)


@pytest.mark.parametrize("arbiters", [0, 1], ids=["a reviewer", "an arbiter"])
async def test_every_statement_can_use_an_index(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, arbiters: int
) -> None:
    db, engine = account_db, app.state.engine
    assert isinstance(engine, AsyncEngine)
    floor = await add_floor(
        client, db, reviewers=2, arbiters=arbiters, slots=1, pending=[0, 1], kind="dry_run"
    )
    [slot] = floor.slots
    await floor.write(slot, label())
    who = await as_reviewer(client, floor, floor.reviewers[-1])
    await give_unit(db, slot, who.member)
    await review_unit(db, floor.prepared[0], floor.reviewers[0])
    item = await floor.item_of(slot)

    with _asked(engine.sync_engine) as asked:
        await _use_everything(who, slot, item, floor.annotators[0].member)
        for revision, chosen in (("none", "accept"), (None, "bypass")):
            seen = revision or (await who.unit(slot))["draft"]["revision"]
            saved = await who.save(slot, decision(chosen=chosen), revision=seen)
            assert saved.status_code == 200, saved.text

    assert len(asked) > 40
    async with engine.connect() as conn:
        for each in dict(asked).items():
            assert await conn.run_sync(_whole_tables, each) == set(), each[0]


async def test_a_statement_no_index_helps_with_is_found(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The check is worth something."""
    del client, account_db
    statement = "SELECT id FROM annotation_record WHERE version = 1"
    async with app.state.engine.connect() as conn:
        assert await conn.run_sync(_whole_tables, (statement, ())) == {"annotation_record"}
