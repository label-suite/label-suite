"""How much a search of an annotator's list asks of the database (spec annotation-list-search
「大任務的搜尋在時間上限內」). The seconds are measured by hand with
``scripts/measure-annotation-reads.mjs``; here is what makes them possible.
"""

import re
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.factories.accounts import add_user
from tests.support.annotation_list import ITEMS, TASK, acting_path, ok_data
from tests.support.annotation_volume import add_large_run, add_large_task
from tests.support.leak_scan import sent_statements
from tests.support.task_list import sign_in, user_id_of

pytestmark = pytest.mark.integration

CALLER = "caller@example.com"


async def test_a_search_takes_as_many_statements_for_any_number_of_items(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 搜尋的句數固定 (10 and 1,000 items)."""
    caller = await sign_in(client, account_db, CALLER)
    user_id = await user_id_of(account_db, CALLER)
    counts: dict[int, list[int]] = {}
    for items in (10, 1_000):
        task = await add_large_task(account_db, user_id, items=items)
        await add_large_run(account_db, task, per_item=1)
        path = acting_path(task.task_id, "annotator", ITEMS)
        for typed, found in (("made-up", items), ("ITEM-7 ", 1), ("nobody wrote this", 0)):
            params: dict[str, Any] = {"runType": "dry_run", "search": typed, "timeZone": "UTC"}
            ok_data(await caller.request("GET", path, params=params))
            with sent_statements(app.state.engine.sync_engine) as sent:
                page = ok_data(await caller.request("GET", path, params=params))
            assert page["total"] >= found
            counts.setdefault(items, []).append(len(sent))

    assert counts[10] == counts[1_000]


# --- 時間不說出別人有多少 -------------------------------------------------------------


@contextmanager
def _reads(engine: Engine) -> Iterator[list[tuple[str, Any]]]:
    """Collect the statements that go through the slots of a run, with their values."""
    seen: list[tuple[str, Any]] = []

    def before(_conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        if "task_annotation_assignment" in statement and statement.startswith(("SELECT", "WITH")):
            seen.append((statement, parameters))

    event.listen(engine, "before_cursor_execute", before)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", before)


GROWS = {
    "task_annotation_assignment",
    "task_run_item",
    "task_item_search_text",
    "annotation_record",
}
"""The tables that have more rows the more others hold and do."""


def _visited(node: dict[str, Any]) -> float:
    """Return how many rows of ``GROWS`` a finished PostgreSQL plan looked at."""
    here = 0.0
    if node.get("Relation Name") in GROWS:
        looked = node["Actual Rows"] + node.get("Rows Removed by Filter", 0)
        here = (looked + node.get("Rows Removed by Index Recheck", 0)) * node["Actual Loops"]
    return here + sum(_visited(child) for child in node.get("Plans", []))


BY_OWN = "ix_task_annotation_assignment_task_id_assignee (task_id=? AND assignee_membership_id=?)"
BY_SLOT = "sqlite_autoindex_task_annotation_assignment_1 (id=?)"
WHOLE_RUN = re.compile(
    r"^SCAN (?!(?:page|anon_1)$)|\(task_run_id=\?\)|\(run_id=\?\)|\(config_version_id=\?\)"
)
"""A plan line of SQLite that goes through what others hold too; ``page`` and
``anon_1`` are the rows of one page."""


async def _work(engine: AsyncEngine, statement: str, parameters: Any) -> float:
    """Return the rows PostgreSQL visits; on SQLite check that it only looks up the caller's.

    SQLite tells the plan and no counts, so there every line has to be a look-up that starts
    from the caller's own slots, or from the slots of the page.
    """
    async with engine.connect() as conn:
        if engine.dialect.name == "sqlite":
            rows = (await conn.exec_driver_sql(f"EXPLAIN QUERY PLAN {statement}", parameters)).all()
            lines = [str(row[-1]) for row in rows]
            assert any(BY_OWN in line or BY_SLOT in line for line in lines), lines
            assert not [line for line in lines if WHOLE_RUN.search(line)], lines
            return 0
        explain = f"EXPLAIN (ANALYZE, FORMAT JSON) {statement}"
        plan = (await conn.exec_driver_sql(explain, parameters)).scalar_one()
        return _visited(plan[0]["Plan"])


async def test_the_work_does_not_tell_how_much_others_have(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    migrated_engine: AsyncEngine,
) -> None:
    """The caller holds 20 items of a run of 2,000 and of one of 6,000: every read of the list
    and of its numbers visits as many rows, so its time says nothing about the others, who have
    worked on their items as well."""
    caller = await sign_in(client, account_db, CALLER)
    user_id = await user_id_of(account_db, CALLER)
    others = [
        (await add_user(account_db, email=f"{n}@example.com", plain=None)).id for n in range(2)
    ]
    asked: list[dict[str, str]] = [
        {},
        {"status": "submitted"},
        *({"search": typed, "timeZone": "UTC"} for typed in ("made-up", "nobody wrote this")),
    ]
    tasks = []
    for items in (2_000, 6_000):
        task = await add_large_task(account_db, user_id, items=items)
        await add_large_run(account_db, task, per_item=2, others=others, mine=20)
        tasks.append(task.task_id)
    if migrated_engine.dialect.name == "postgresql":  # nothing ever collects them on SQLite
        async with migrated_engine.connect() as conn:
            await conn.exec_driver_sql("ANALYZE")
            await conn.commit()

    texts: list[list[str]] = []
    visited: list[list[float]] = []
    for task_id in tasks:
        with _reads(app.state.engine.sync_engine) as seen:
            for more in asked:
                params = {"runType": "dry_run", **more}
                path = acting_path(task_id, "annotator", ITEMS)
                ok_data(await caller.request("GET", path, params=params))
            path = acting_path(task_id, "annotator", TASK)
            ok_data(await caller.request("GET", path, params={"runType": "dry_run"}))
        # The history looks up the page's items one by one, whoever holds them.
        reads = [each for each in seen if "assignee_membership_id" in each[0].split("WHERE")[-1]]
        assert len(reads) >= 8
        texts.append([statement for statement, _ in reads])
        visited.append([await _work(migrated_engine, *each) for each in reads])

    few, many = visited
    assert texts[0] == texts[1]
    assert not [
        (before, after, statement)
        for before, after, statement in zip(few, many, texts[0], strict=True)
        if before != after
    ]
