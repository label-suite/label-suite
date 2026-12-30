"""How much a search of an annotator's list asks of the database (spec annotation-list-search
「大任務的搜尋在時間上限內」). The seconds are measured by hand with
``scripts/measure-annotation-reads.mjs``; here is what makes them possible.
"""

import re
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.dataset.service.public_columns import ANSWERS
from app.modules.task.models import (
    AnnotationHistoryEvent,
    Task,
    TaskAnnotationAssignment,
)
from app.modules.task.repository.search_texts import SearchTextRepository
from tests.conftest import TEST_DATABASE_URL
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.annotation_list import ITEMS, TASK, acting_path, ok_data
from tests.support.annotation_volume import LargeTask, add_large_run, add_large_task
from tests.support.large_records import WHEN, write_rows
from tests.support.leak_scan import sent_statements
from tests.support.query_plans import asked_of, visits_of
from tests.support.task_list import sign_in, user_id_of

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]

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

GROWS = (
    "task_annotation_assignment",
    "task_run_item",
    "task_item_search_text",
    "annotation_record",
    "annotation_history_event",
    "dataset_item",
)
"""The tables that have more rows the more others hold and do, and the larger the dataset is."""


@contextmanager
def _reads(engine: Engine) -> Iterator[list[tuple[str, Any]]]:
    """Collect every statement of a request, whatever it is about, with its values."""
    seen: list[tuple[str, Any]] = []

    def before(_conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        if statement.lstrip().startswith(("SELECT", "WITH", "DELETE")):
            seen.append((statement, parameters))

    event.listen(engine, "before_cursor_execute", before)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", before)


def _visited(node: dict[str, Any]) -> float:
    """Return how many rows of ``GROWS`` a finished PostgreSQL plan looked at."""
    here = 0.0
    if node.get("Relation Name") in GROWS:
        looked = node["Actual Rows"] + node.get("Rows Removed by Filter", 0)
        here = (looked + node.get("Rows Removed by Index Recheck", 0)) * node["Actual Loops"]
    return here + sum(_visited(child) for child in node.get("Plans", []))


WALKS = re.compile(
    rf"^SCAN (?:{'|'.join(GROWS)})\b"
    rf"|^SEARCH (?:{'|'.join(GROWS)})\b.*"
    r"\((?:task_run_id|run_id|config_version_id|dataset_import_batch_id|task_id)=\?\)"
    r"|^SEARCH annotation_history_event\b(?!.*\bactor_membership_id=\?)"
)
"""A plan line of SQLite that goes through what others hold too."""


async def _work(engine: AsyncEngine, statement: str, parameters: Any) -> float:
    """Return the rows PostgreSQL visits; on SQLite check that nothing walks through a table.

    SQLite tells the plan and no counts, so there every line about these tables has to be a
    look-up by the caller's own slots or by what they lead to.
    """
    async with engine.connect() as conn:
        if engine.dialect.name == "sqlite":
            rows = (await conn.exec_driver_sql(f"EXPLAIN QUERY PLAN {statement}", parameters)).all()
            lines = [str(row[-1]) for row in rows]
            assert not [line for line in lines if WALKS.search(line)], lines
            return 0
        explain = f"EXPLAIN (ANALYZE, FORMAT JSON) {statement}"
        plan = (await conn.exec_driver_sql(explain, parameters)).scalar_one()
        return _visited(plan[0]["Plan"])


async def _statistics(engine: AsyncEngine, *, collected: bool) -> None:
    """Let PostgreSQL collect its statistics, or forget them as for a table just filled.

    Nothing ever collects them on SQLite.
    """
    if engine.dialect.name != "postgresql":
        return
    async with engine.connect() as conn:
        await conn.exec_driver_sql("ANALYZE")
        if not collected:
            names = ", ".join(f"'{name}'::regclass" for name in GROWS)
            forget = f"DELETE FROM pg_statistic WHERE starelid IN ({names})"  # noqa: S608
            await conn.exec_driver_sql(forget)
        await conn.commit()


ASKED: list[tuple[str, dict[str, str]]] = [
    (TASK, {}),
    (ITEMS, {}),
    (ITEMS, {"status": "submitted"}),
    (ITEMS, {"search": "made-up", "timeZone": "UTC"}),
    (ITEMS, {"search": "nobody wrote this", "timeZone": "UTC"}),
]


async def _hide_events(db: AsyncSession, task: LargeTask, count: int) -> None:
    """Let somebody else have done ``count`` things with every item the caller holds."""
    former = await add_user(db, email=f"{uuid.uuid4().hex}@example.com", plain=None)
    member = await add_membership(db, task_id=task.task_id, user_id=former.id)
    slot = TaskAnnotationAssignment
    own = (
        await db.execute(
            select(slot.id, slot.task_run_id).where(slot.assignee_membership_id == task.member_id)
        )
    ).all()
    assert len(own) == 20
    await write_rows(
        db,
        AnnotationHistoryEvent,
        (
            {
                "id": uuid.uuid4(),
                "task_id": task.task_id,
                "run_id": run_id,
                "assignment_id": slot_id,
                "event_no": 100 + number,
                "actor_membership_id": member.id,
                "actor_task_role": "annotator",
                "action": "draft_saved",
                "reason": "",
                "occurred_at": WHEN,
            }
            for slot_id, run_id in own
            for number in range(count)
        ),
    )
    await db.commit()


@pytest.mark.parametrize("statistics", ["missing", "outdated", "collected"])
async def test_the_work_does_not_tell_how_much_others_have(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    migrated_engine: AsyncEngine,
    statistics: str,
) -> None:
    """The caller holds 20 items of a run of 2,000 and of one of 6,000: every read of the list
    and of its numbers visits as many rows, so its time says nothing about the others, who have
    worked on their items as well. On his own items a former annotator did 2 things each or 60,
    which are visited no more than counted. Every statement counts, also those of a new process."""
    caller = await sign_in(client, account_db, CALLER)
    user_id = await user_id_of(account_db, CALLER)
    others = [
        (await add_user(account_db, email=f"{n}@example.com", plain=None)).id for n in range(2)
    ]
    tasks = []
    for items, hidden in ((2_000, 2), (6_000, 60)):
        task = await add_large_task(account_db, user_id, items=items)
        await add_large_run(account_db, task, per_item=2, others=others, mine=20)
        await _hide_events(account_db, task, hidden)
        if statistics == "outdated" and not tasks:
            await _statistics(migrated_engine, collected=True)
        tasks.append(task.task_id)
    if statistics != "outdated":
        await _statistics(migrated_engine, collected=statistics == "collected")

    texts: list[list[str]] = []
    visited: list[list[float]] = []
    for task_id in tasks:
        with _reads(app.state.engine.sync_engine) as seen:
            for part, more in ASKED:
                ANSWERS.clear()
                path = acting_path(task_id, "annotator", part)
                params = {"runType": "dry_run", **more}
                ok_data(await caller.request("GET", path, params=params))
        reads = [each for each in seen if any(name in each[0] for name in GROWS)]
        assert len(reads) >= 15
        texts.append([statement for statement, _ in reads])
        visited.append([await _work(migrated_engine, *each) for each in reads])

    few, many = visited
    assert texts[0] == texts[1]
    assert not [
        (before, after, statement)
        for before, after, statement in zip(few, many, texts[0], strict=True)
        if before != after
    ]


async def test_deleting_texts_never_goes_through_the_others(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """The texts of a large dataset are there before anything has counted them."""
    creator = await add_user(account_db, email="creator@example.com", plain=None)
    task = await add_large_task(account_db, creator.id, items=6_000)
    await _statistics(migrated_engine, collected=False)
    row = await account_db.get_one(Task, task.task_id, populate_existing=True)
    texts = SearchTextRepository(account_db)

    with _reads(migrated_engine.sync_engine) as seen:
        await texts.delete_items(row.current_config_version_id, task.items[:20])
    assert len(await texts.items(row.current_config_version_id)) == 5_980
    await account_db.rollback()

    [(statement, parameters)] = seen
    assert await _work(migrated_engine, statement, parameters[0]) <= 1


@pytest.mark.postgres
@pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)")
async def test_no_kept_plan_goes_through_the_run_for_each_item(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """PostgreSQL may keep one plan for every value of a statement, and that has to do as well."""
    engine: AsyncEngine = app.state.engine
    caller = await sign_in(client, account_db, CALLER)
    other = await add_user(account_db, email="other@example.com", plain=None)
    task = await add_large_task(account_db, await user_id_of(account_db, CALLER), items=2_000)
    await add_large_run(account_db, task, per_item=1, others=[other.id], mine=200)
    await _statistics(engine, collected=True)

    for part, more in ASKED:
        with asked_of(engine.sync_engine) as asked:
            params = {"runType": "dry_run", **more}
            path = acting_path(task.task_id, "annotator", part)
            ok_data(await caller.request("GET", path, params=params))
        visits = await visits_of(engine, asked, generic=True)
        assert 0 < max(visits) <= 3 * 2_000, (part, more, sorted(visits)[-3:])
