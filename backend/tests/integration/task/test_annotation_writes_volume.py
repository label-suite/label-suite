"""A submission asks the database as often however long the list is (spec annotation-submission
"送出後說得出下一筆"; design D6). How long 200,000 items take is measured by
``scripts/measure-annotation-reads.mjs``.
"""

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.annotation_volume import (
    add_large_run,
    add_large_task,
)
from tests.support.large_records import add_large_records, all_but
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
        assert 0 < times["next item"] < times["submission"]
        assert 0 < times["locks held"] < times["submission"]

    assert counted[10] == counted[2_000]
