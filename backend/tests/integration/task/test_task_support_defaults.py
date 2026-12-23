"""The tasks the tests start from have a dataset, as every task will (#1200 design D11).

A draft without one is prepared by the factory alone, for the tests of old drafts.
"""

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.accounts import add_user
from tests.factories.tasks import add_draft_without_dataset
from tests.support.browser import Browser
from tests.support.task_list import seed_list, stored_task
from tests.support.task_settings import create_task, read_detail

pytestmark = pytest.mark.integration


async def test_a_created_task_has_the_dataset_its_request_describes(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await create_task(
        client,
        account_db,
        datasetRecordCount=7,
        samplingValue=2,
        fieldRoles={"b": "input", "a": "evidence", "c": "unused"},
        rowSource=["data", 1],
    )

    assert (await stored_task(account_db, task_id)).dataset_version_id is not None
    detail = await read_detail(leader, task_id)
    assert (detail["totalItemCount"], detail["fieldOrder"]) == (7, ["b", "a"])


async def test_the_seeded_tasks_have_one(account_db: AsyncSession) -> None:
    seed = await seed_list(account_db)

    for task_id in seed.by_status.values():
        assert (await stored_task(account_db, task_id)).dataset_version_id is not None


async def test_an_old_draft_has_none_and_can_be_read(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The back-end half of "舊草稿準備得出來"."""
    user = await add_user(account_db, email="old@example.com")
    task = await add_draft_without_dataset(account_db, user.id)
    leader = Browser(client)
    assert (await leader.sign_in("old@example.com")).status_code == 201

    detail = await read_detail(leader, task.id)

    assert (await stored_task(account_db, task.id)).dataset_version_id is None
    assert detail["totalItemCount"] is None
    assert detail["fieldRoles"] == {"text": "input", "label": "output"}
