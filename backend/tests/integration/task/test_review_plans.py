"""No statement of a reviewer's workspace has to go through a whole table (design D9).

How long they take in a run of 200,000 items is measured by ``test_review_volume.py``. Here every
statement of the five operations is explained in a small database, which already shows whether an
index can serve it: SQLite chooses by the shape of the statement, and PostgreSQL is told to avoid
reading a table from end to end, so that it only does where it has no other way.
"""

import json
import re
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
from tests.support.review_workspace import FILE, Reviewer, as_reviewer, decision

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


_NAMED = re.compile(rf"\b({'|'.join(sorted(LARGE))}) AS \"?(\w+)")


def _whole_tables(conn: Connection, asked: Asked) -> set[str]:
    """Return the large tables the database would read from end to end for a statement.

    Going through a whole index counts as well. SQLite calls a table by the name the statement
    gives it, so that is looked up; it says only ``SCAN`` when nothing narrows what it reads.
    """
    statement, values = asked
    named = {alias: table for table, alias in _NAMED.findall(statement)}
    try:
        if conn.dialect.name == "sqlite":
            rows = conn.exec_driver_sql(f"EXPLAIN QUERY PLAN {statement}", values)
            steps = [str(row[-1]).split() for row in rows]
            return {named.get(step[1], step[1]) for step in steps if step[0] == "SCAN"} & LARGE
        conn.execute(text("SET LOCAL enable_seqscan = off"))
        found = conn.exec_driver_sql(f"EXPLAIN (FORMAT JSON) {statement}", values).scalar_one()
    finally:
        conn.rollback()
    plan = json.loads(found) if isinstance(found, str) else found
    return set(_scanned(plan[0]["Plan"])) & LARGE


def _is_bitmap_narrowed(step: dict[str, Any]) -> bool:
    """Whether every index a bitmap is made of is asked for something."""
    return "Index Cond" in step or (
        bool(step.get("Plans")) and all(map(_is_bitmap_narrowed, step["Plans"]))
    )


def _scanned(plan: dict[str, Any]) -> Iterator[str]:
    # A bitmap of an index is made by the steps below the one that names the table.
    below = plan.get("Plans", ()) if plan["Node Type"] == "Bitmap Heap Scan" else ()
    is_narrowed = "Index Cond" in plan or (bool(below) and all(map(_is_bitmap_narrowed, below)))
    if "Relation Name" in plan and "Scan" in plan["Node Type"] and not is_narrowed:
        yield plan["Relation Name"]
    for each in plan.get("Plans", ()):
        yield from _scanned(each)


async def _use_everything(who: Reviewer, unit: object, item: object, annotator: object) -> None:
    await who.frame()
    await who.frame(item, annotator)
    await who.column()
    await who.unit(unit)
    version = (await who.frame())["guidelineId"]
    for group in ("annotator", "reviewer"):
        # There is no such file, which is only told after everything was read.
        told = await who.ask(FILE, group=group, guidelineId=version)
        assert told.status_code == 404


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


@pytest.mark.parametrize(
    "statement",
    [
        "SELECT id FROM annotation_record WHERE version = 1",
        "SELECT records.id FROM annotation_record AS records WHERE records.version = 1",
        "SELECT run_id FROM annotation_record AS records WHERE records.status <> 'abandoned'",
        "SELECT (SELECT count(*) FROM annotation_record AS records) FROM task",
    ],
    ids=["by its name", "by another name", "through an index", "in a subquery"],
)
async def test_a_statement_that_reads_everything_is_found(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, statement: str
) -> None:
    """The check is worth something."""
    del client, account_db
    async with app.state.engine.connect() as conn:
        assert await conn.run_sync(_whole_tables, (statement, ())) == {"annotation_record"}
