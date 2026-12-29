"""How long each count behind a reviewer's task summary takes in a very large run (#1479).

``scripts/measure-annotation-reads.mjs`` sends this file to ``python -`` in the measured back-end
container, so it imports the application and nothing of the tests. It counts the slots, the units
and the items of the largest run, each three times in a snapshot of its own as the summary does,
and prints the longest seconds of each. The whole summary is measured on the way of the route.
"""

import asyncio
import json
import time
from collections.abc import Awaitable, Callable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.config import DatabaseSettings
from app.core.db import create_engine, read_snapshot
from app.modules.task.models import TaskReviewerRosterMember, TaskRun
from app.modules.task.repository import ReviewUnitRepository, RunProgressRepository
from app.modules.task.repository.unsubmitted_items import UnsubmittedItemRepository

TIMES = 3


async def counts_once(engine: AsyncEngine) -> dict[str, float]:
    """Return the longest seconds of each count, for the run most reviewers share."""
    longest: dict[str, float] = {}
    roster = TaskReviewerRosterMember
    async with async_sessionmaker(engine)() as db:
        found = await db.execute(
            select(TaskRun.task_id, TaskRun.id)
            .join(roster, roster.task_id == TaskRun.task_id)
            .where(roster.sort_order > 0, TaskRun.item_count > 1)
            .limit(1)
        )
        task_id, run_id = found.one()
        await db.commit()
        counts: dict[str, Callable[[], Awaitable[object]]] = {
            "slot counts": lambda: RunProgressRepository(db).slot_counts(task_id, run_id),
            "unit counts": lambda: ReviewUnitRepository(db).state_counts([run_id]),
            "item counts": lambda: UnsubmittedItemRepository(db).counts(run_id),
        }
        for name, count in counts.items():
            for _ in range(TIMES):
                async with read_snapshot(db):
                    started = time.perf_counter()
                    assert await count() is not None
                    seconds = time.perf_counter() - started
                longest[name] = max(seconds, longest.get(name, 0.0))
    return longest


async def main() -> None:
    engine = create_engine(DatabaseSettings())
    try:
        print(json.dumps(await counts_once(engine)))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
