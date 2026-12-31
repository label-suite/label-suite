"""A submission asks the database as often however long the list is (spec annotation-submission
"送出後說得出下一筆"; design D6). How long 200,000 items take is measured by
``scripts/measure-annotation-reads.mjs``.
"""

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.annotator_work_rules import ShareKey
from app.modules.task.models import TaskAnnotationAssignment, TaskRunItem
from app.modules.task.repository.next_item import NextItemRepository
from tests.support.annotation_volume import (
    add_large_run,
    add_large_task,
)
from tests.support.large_records import add_large_records, all_but
from tests.support.shared_run import add_shared_run, is_done
from tests.support.submission_probe import submit_once
from tests.support.task_list import sign_in, user_id_of

pytestmark = pytest.mark.integration


async def test_a_long_list_costs_no_more_statements(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 二十萬筆只剩最後一筆, the number of statements (10 and 2,000 items)."""
    await sign_in(client, account_db, "ann@example.com")
    user_id = await user_id_of(account_db, "ann@example.com")
    counted = {}
    for items in (10, 2_000):
        task = await add_large_task(account_db, user_id, items=items)
        run_id = await add_large_run(account_db, task, per_item=1, records=False)
        await add_large_records(account_db, run_id, all_but(items))
        times, counted[items] = await submit_once(migrated_engine, task.task_id)
        assert 0 < times["next item, database"] < times["next item"] < times["submission"]
        assert 0 < times["locks held"] < times["submission"]

    assert counted[10] == counted[2_000]


async def test_the_shared_run_is_what_the_script_measures(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 五十位成員的二十萬筆, only smaller: of the three who are measured one has his
    last item left, one everything but his first and one the second half; each has a next one."""
    await sign_in(client, account_db, "ann@example.com")
    user_id = await user_id_of(account_db, "ann@example.com")
    items, people = 60, 6
    task_id, run_id = await add_shared_run(account_db, user_id, items=items, people=people)

    left = {
        first: [place for place in range(first, items + 1, people) if not is_done(place, items, 6)]
        for first in range(1, people + 1)
    }
    found = {}
    for place in (1, 2, 3):
        rows = await account_db.execute(
            select(TaskRunItem.list_position, TaskAnnotationAssignment.assignee_membership_id)
            .join(
                TaskAnnotationAssignment,
                TaskAnnotationAssignment.dataset_item_id == TaskRunItem.dataset_item_id,
            )
            .where(TaskRunItem.task_run_id == run_id, TaskRunItem.list_position == place)
        )
        [(_, member)] = rows
        listed = {
            item: position
            for position, item in await account_db.execute(
                select(TaskRunItem.list_position, TaskRunItem.dataset_item_id)
            )
        }
        await account_db.commit()
        here = next(item for item, position in listed.items() if position == place)
        async with AsyncSession(migrated_engine) as db:
            share = ShareKey(member, run_id)
            following = await NextItemRepository(db).next_unsubmitted(share, here)
        assert following is not None
        found[place] = listed[following]
        times, _ = await submit_once(migrated_engine, task_id, place)
        assert 0 < times["next item"] < times["submission"]

    assert found == {1: 55, 2: 8, 3: 33}
    assert left == {1: [55], 2: [*range(8, 61, 6)], 3: [*range(33, 61, 6)], 4: [], 5: [], 6: []}
