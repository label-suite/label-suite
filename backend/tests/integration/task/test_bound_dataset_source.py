"""Publishing and the overview read the version the task is bound to (spec dataset-item-source
"任務只能用已定版的版本發布", "沒有資料集的任務不能發布", "總筆數是綁定版本的真實筆數").

Everything is real: the import, the binding, the source and the routes.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetVersion
from app.modules.dataset.service import sealed_version
from app.modules.task.dataset_items import DatasetBinding
from app.modules.task.models import Task
from app.modules.task.repository import TaskCreationRepository
from app.modules.task.service.dataset_sources import BoundDatasetSource, get_dataset_item_source
from tests.factories.datasets import SourceFile, source_file
from tests.support.bound_dataset import bind_dataset, write_dataset
from tests.support.publications import (
    NOTHING,
    ReadyTask,
    add_ready_task,
    end_round,
    left_behind,
    next_round,
    overview_path,
    published,
    send_publication,
    stored_runs,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import stored_task

pytestmark = pytest.mark.integration


async def _overview(task: ReadyTask) -> dict[str, Any]:
    response = await task.leader.request("GET", overview_path(task.id))
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def _refused(db: AsyncSession, task: ReadyTask) -> list[str]:
    """Publish R1, assert a refusal that wrote nothing, and return the codes."""
    body = assert_status(
        await send_publication(task.leader, task.id), 400, "TASK_PUBLICATION_INVALID"
    )
    assert await left_behind(db) == NOTHING
    assert (await stored_task(db, task.id)).status == "draft"
    return [error["code"] for error in body["errors"]]


def _files() -> list[SourceFile]:
    return [
        source_file([{"text": f"{name}{row}"} for row in range(1, count + 1)], public=["text"])
        for name, count in (("a", 60), ("b", 40))
    ]


def _answered(last: str) -> SourceFile:
    """Return 30 records whose last one is test data with ``last`` as its answer."""
    records = [{"text": "t", "label": "x", "split": "train"} for _ in range(29)]
    records.append({"text": "t", "label": last, "split": "test"})
    return source_file(records, public=["text"], answer=["label"], split=["split"])


# --- 任務只能用已定版的版本發布 ---------------------------------------------------------


async def test_a_draft_version_can_neither_be_bound_nor_published(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[05-03-S41] Scenario: 任務只能綁已定版的版本."""
    task = await add_ready_task(audit_client, audit_db, rows=None)
    creator = (await stored_task(audit_db, task.id)).created_by_user_id
    draft = (await write_dataset(audit_db, creator, sealed=False)).version_id

    bound = await TaskCreationRepository(audit_db).bind_dataset(
        task.id, draft, sealed_version(draft)
    )
    await audit_db.commit()

    assert bound is False
    assert (await stored_task(audit_db, task.id)).dataset_version_id is None

    # Written past the application, to show that publishing checks it again.
    await audit_db.execute(update(Task).where(Task.id == task.id).values(dataset_version_id=draft))
    await audit_db.commit()
    assert await _refused(audit_db, task) == ["dataset_not_ready"]


async def test_a_round_points_at_the_bound_version_and_its_items(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 回合指向真實的版本與項目; 已用試標顯示成分數 (the API half)."""
    task = await add_ready_task(audit_client, audit_db, files=_files())
    assert task.dataset is not None

    await published(task)

    (run,) = await stored_runs(audit_db, task.id)
    assert run.cycle.dataset_version_id == task.dataset.version_id
    assert len(run.items) == 20
    assert set(run.items) <= set(task.items)
    overview = await _overview(task)
    assert (overview["totalItemCount"], overview["usedTrialItemCount"]) == (100, 20)
    assert overview["officialPoolItemCount"] == 80


async def test_a_cycle_keeps_its_version_when_the_task_gets_another(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """發布的 R1 固定當時綁定的版本，之後換檔不影響這一輪."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    later = await bind_dataset(audit_db, task.id, rows=30)

    await published(task, next_round(1))

    first, second = await stored_runs(audit_db, task.id)
    assert first.cycle.id == second.cycle.id
    assert set(second.items) <= set(task.items)
    assert not set(second.items) & set(later.items)
    assert (await _overview(task))["totalItemCount"] == 100


# --- 沒有資料集的任務不能發布 -----------------------------------------------------------


async def test_without_a_dataset_a_declared_count_is_not_used(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 沒有來源時不能發布."""
    task = await add_ready_task(audit_client, audit_db, declared=100, rows=None)

    assert await _refused(audit_db, task) == ["dataset_missing"]
    assert (await _overview(task))["totalItemCount"] is None


# --- 來源本身 ---------------------------------------------------------------------------


async def test_the_source_reads_version_count_reason_and_items_in_source_order(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    source = get_dataset_item_source()
    task = await add_ready_task(audit_client, audit_db, files=_files())
    assert task.dataset is not None
    version = task.dataset.version_id

    expected = DatasetBinding(version, 100, None)
    assert await source.binding(audit_db, task.id) == expected
    assert await source.binding(audit_db, task.id, version) == expected
    assert tuple(await source.item_ids(audit_db, task.id, version)) == task.items


async def test_a_version_that_does_not_exist_is_no_dataset(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    task = await add_ready_task(audit_client, audit_db)
    source = BoundDatasetSource()

    assert await source.binding(audit_db, task.id, uuid.uuid4()) is None
    assert await source.binding(audit_db, uuid.uuid4()) is None
    with pytest.raises(LookupError):
        await source.item_ids(audit_db, task.id, uuid.uuid4())


async def test_one_test_record_without_an_answer_blocks_the_version(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """The reason is known here; the answer to the leader and the overview say only not ready."""
    task = await add_ready_task(audit_client, audit_db, files=[_answered("x"), _answered("")])

    found = await BoundDatasetSource().binding(audit_db, task.id)

    assert found is not None
    assert (found.item_count, found.block_reason) == (60, "incomplete_records")
    (option,) = (await _overview(task))["publications"]
    unmet = [condition["key"] for condition in option["conditions"] if not condition["met"]]
    assert unmet == ["datasetReady"]
    state = await audit_db.scalar(
        select(DatasetVersion.state).where(DatasetVersion.id == found.version_id)
    )
    assert state == "sealed"
