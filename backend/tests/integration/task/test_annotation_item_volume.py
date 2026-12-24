"""How much a search of an annotator's list asks of the database (spec annotation-list-search
「大任務的搜尋在時間上限內」). The seconds are measured by hand with
``scripts/measure-annotation-reads.mjs``; here is what makes them possible.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.annotator_work_rules import ShareKey
from app.modules.task.item_summary import count_words
from app.modules.task.repository.search_texts import SearchTextRepository
from tests.factories.accounts import add_user
from tests.support.annotation_list import ITEMS, acting_path, ok_data
from tests.support.annotation_volume import add_large_run, add_large_task
from tests.support.leak_scan import sent_statements
from tests.support.task_list import sign_in, stored_task, user_id_of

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


@contextmanager
def _searches(engine: Engine) -> Iterator[list[tuple[str, Any]]]:
    """Collect the statement that compares the texts, with its values."""
    seen: list[tuple[str, Any]] = []

    def before(_conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        if "task_item_search_text.search_text" in statement:
            seen.append((statement, parameters))

    event.listen(engine, "before_cursor_execute", before)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", before)


async def _plan(engine: AsyncEngine, statement: str, parameters: Any) -> list[str]:
    """Return how the database would read the texts themselves, one line each."""
    explain = "EXPLAIN QUERY PLAN " if engine.dialect.name == "sqlite" else "EXPLAIN "
    async with engine.connect() as conn:
        rows = (await conn.exec_driver_sql(explain + statement, parameters)).all()
    lines = [str(row[-1]).strip() for row in rows]
    return [
        line
        for line in lines
        if "task_item_search_text" in line and not line.startswith(("Filter", "Index Cond"))
    ]


@pytest.mark.parametrize("mine", [None, 20], ids=["every item", "a small share"])
async def test_the_texts_are_read_in_the_order_they_were_written(
    account_db: AsyncSession, migrated_engine: AsyncEngine, mine: int | None
) -> None:
    """Going from the share to each text instead reads all over the disk. PostgreSQL would do
    that when it has no statistics yet, as right after publishing, and also when it has."""
    people = [
        (await add_user(account_db, email=f"{n}@example.com", plain=None)).id for n in range(3)
    ]
    task = await add_large_task(account_db, people[0], items=2_000)
    run = await add_large_run(account_db, task, per_item=2, others=people[1:], mine=mine)
    share = ShareKey(task.member_id, run)
    version = (await stored_task(account_db, task.task_id)).current_config_version_id

    for with_statistics in (False, True):
        if with_statistics:
            async with migrated_engine.connect() as conn:
                await conn.exec_driver_sql("ANALYZE")
                await conn.commit()
        with _searches(migrated_engine.sync_engine) as seen:
            found = await SearchTextRepository(account_db).matching(
                version, share, "made-up", count_words("en")
            )
        await account_db.commit()
        assert len(found) == (mine or 2_000)
        [(statement, parameters)] = seen
        [line] = await _plan(migrated_engine, statement, parameters)
        # The key starts with the item, so only a look-up by item would go through it.
        assert "autoindex" not in line and "pk_task_item_search_text" not in line, line
