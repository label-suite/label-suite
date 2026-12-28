"""What is there of the versions of two tasks, for scripts/measure-dataset-import.mjs only.

``prepare <task> <other task>`` prepares the search texts of the first task's dataset the way a
publication does, and writes a run with every item of the other one, because each deleted item is
looked up among the items of all runs. ``count <version>`` prints what is there of a version. Both
print one line of JSON with numbers and an identifier, never content.
"""

import asyncio
import json
import sys
import uuid
from typing import Any

from sqlalchemy import func, insert, literal, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import utc_now
from app.core.config import DatabaseSettings, load_settings
from app.core.db import create_engine
from app.modules.dataset.models import DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.task.models import (
    Task,
    TaskConfigVersion,
    TaskItemSearchText,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
)
from app.modules.task.service.search_texts import SearchTextSource, SearchTextWriter
from app.modules.task.task_settings_rules import StoredSettings


def _bound(task: Task) -> uuid.UUID:
    if task.dataset_version_id is None:
        raise LookupError("the task has no dataset")
    return task.dataset_version_id


async def _prepare_texts(db: AsyncSession, task: Task) -> None:
    version = await db.get_one(TaskConfigVersion, task.current_config_version_id)
    config = StoredSettings.from_payload(
        name="",
        sampling_value=0,
        payload=version.config_payload,
        agreement_overrides={},
        reset_setting_keys=(),
    )
    source = SearchTextSource(task.id, version.id, config, _bound(task))
    await db.commit()
    await SearchTextWriter(db).fill(source)


async def _run_everything(db: AsyncSession, task: Task) -> None:
    now, drawn = utc_now(), {"selection_seed": "made-up", "selection_algorithm_version": "v1"}
    cycle = TaskRunCycle(
        id=uuid.uuid4(),
        task_id=task.id,
        cycle_no=1,
        dataset_version_id=task.dataset_version_id,
        config_version_id=task.current_config_version_id,
        opened_at=now,
        **drawn,
    )
    snapshot = TaskSampleSnapshot(
        id=uuid.uuid4(),
        task_run_cycle_id=cycle.id,
        requested_sampling_value=None,
        target_agreement_overrides={},
        min_annotators=2,
        selection_manifest_ref="made-up",
        selected_item_digest="0" * 64,
        locked_at=now,
        locked_by_user_id=task.created_by_user_id,
        **drawn,
    )
    run = TaskRun(
        id=uuid.uuid4(),
        task_id=task.id,
        task_run_cycle_id=cycle.id,
        run_type="official_run",
        trial_round_id=None,
        sample_snapshot_id=snapshot.id,
        guideline_version_id=task.current_guideline_version_id,
        item_count=1,
        publication_idempotency_key=uuid.uuid4().hex,
        publication_request_digest="0" * 64,
        created_by_user_id=task.created_by_user_id,
        created_at=now,
    )
    for row in (cycle, snapshot, run):
        db.add(row)
        await db.flush()
    items = (
        select(
            literal(run.id, TaskRunItem.task_run_id.type),
            DatasetItem.id,
            literal(cycle.id, TaskRunItem.task_run_cycle_id.type),
            func.row_number().over(order_by=DatasetItem.source_row_no),
        )
        .join(DatasetImportBatch, DatasetImportBatch.id == DatasetItem.dataset_import_batch_id)
        .where(DatasetImportBatch.dataset_version_id == task.dataset_version_id)
    )
    columns = ["task_run_id", "dataset_item_id", "task_run_cycle_id", "list_position"]
    await db.execute(insert(TaskRunItem).from_select(columns, items))
    await db.commit()


async def _count(db: AsyncSession, version_id: uuid.UUID) -> dict[str, Any]:
    async def rows(statement: Any) -> int:
        return int(await db.scalar(statement) or 0)

    batches = select(DatasetImportBatch.id).where(
        DatasetImportBatch.dataset_version_id == version_id
    )
    return {
        "version": str(version_id),
        "state": await db.scalar(
            select(DatasetVersion.state).where(DatasetVersion.id == version_id)
        ),
        "items": await rows(
            select(func.count(DatasetItem.id)).where(
                DatasetItem.dataset_import_batch_id.in_(batches)
            )
        ),
        # Of all versions: the texts of a version whose items are gone could not be told apart.
        "texts": await rows(select(func.count()).select_from(TaskItemSearchText)),
        "runItems": await rows(select(func.count()).select_from(TaskRunItem)),
    }


async def _main(what: str, *ids: str) -> None:
    engine = create_engine(load_settings(DatabaseSettings))
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            version_id = uuid.UUID(ids[0])
            if what == "prepare":
                task, other = [await db.get_one(Task, uuid.UUID(each)) for each in ids]
                version_id = _bound(task)
                await _run_everything(db, other)
                await _prepare_texts(db, task)
            print(json.dumps(await _count(db, version_id)))
    finally:
        await engine.dispose()


asyncio.run(_main(*sys.argv[1:]))
