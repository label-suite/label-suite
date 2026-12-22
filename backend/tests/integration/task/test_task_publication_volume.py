"""How many statements a large publication takes (trial-rounds system-design §抽樣與指派).

With 100 annotators, an official run of 10,000 items and a dry run of 2,000 items with three
annotators each are sent once. The number of statements is fixed but for the batches of
5,000 items or slots; it never follows the size of the team. The same dry run with a tenth
of the items and of the team shows that.
"""

from collections import Counter
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetItemSource
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.publications import (
    FIRST_ROUND,
    ReadyTask,
    add_ready_task,
    end_round,
    official,
    published,
    stored_runs,
)

pytestmark = pytest.mark.integration

Serve = Callable[[DatasetItemSource], None]
SLOTS = "task_annotation_assignment"
ITEMS = "task_run_item"

FIXED = [18, 18, 17]
"""Every other statement of the request, reading the session and authorizing it included: a
first round, the same with a larger team, and the official run."""


@contextmanager
def _statements(app: FastAPI) -> Iterator[list[str]]:
    engine: Engine = app.state.engine.sync_engine
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        seen.append(" ".join(statement.split()))

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)


def _batches(statements: list[str]) -> tuple[int, int]:
    """Return how many ``INSERT`` statements wrote items and how many wrote slots."""
    items = sum(s.startswith(f"INSERT INTO {ITEMS}") for s in statements)
    slots = sum(s.startswith(f"INSERT INTO {SLOTS}") for s in statements)
    return items, slots


async def _publish(app: FastAPI, task: ReadyTask, body: dict[str, Any]) -> list[str]:
    with _statements(app) as statements:
        await published(task, body)
    return statements


async def test_the_statements_follow_the_batches_and_not_the_team(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    serve_source: Serve,
) -> None:
    serve_source(ScriptedDatasetSource(item_ids(12_000)))
    small = await add_ready_task(audit_client, audit_db, sampling_value=200, annotators=10)
    large = await add_ready_task(audit_client, audit_db, sampling_value=2_000, annotators=100)

    few = await _publish(app, small, dict(FIRST_ROUND))
    many = await _publish(app, large, dict(FIRST_ROUND))
    await end_round(audit_db, large.id)
    last = await _publish(app, large, official(1))

    assert _batches(few) == (1, 1)
    assert _batches(many) == (1, 2)
    assert _batches(last) == (2, 2)
    fixed = [len(statements) - sum(_batches(statements)) for statements in (few, many, last)]
    assert fixed == FIXED
    dry, run = await stored_runs(audit_db, large.id)
    assert (len(dry.items), len(dry.assignees)) == (2_000, 6_000)
    assert set(Counter(dry.assignees).values()) == {60}
    assert (len(run.items), len(run.assignees)) == (10_000, 10_000)
    assert Counter(run.assignees) == dict.fromkeys(large.annotators, 100)
