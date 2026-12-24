"""The prepared texts of the annotation list's search, for tests that publish nothing themselves.

Publishing prepares them. A test that writes a run straight to the tables calls
``prepare_search_texts``, which runs the same writer, so there is no second rule here.
"""

import uuid
from collections.abc import Mapping

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task, TaskConfigVersion, TaskItemSearchText, TaskRunCycle
from app.modules.task.service.search_texts import SearchTextSource, SearchTextWriter
from app.modules.task.task_settings_rules import StoredSettings

__all__ = ["prepare_search_texts", "source_of", "stored_texts"]


async def source_of(
    db: AsyncSession, config_version_id: uuid.UUID, dataset_version_id: uuid.UUID
) -> SearchTextSource:
    """Return the source of one configuration version as it is stored now."""
    version = await db.get_one(TaskConfigVersion, config_version_id, populate_existing=True)
    config = StoredSettings.from_payload(
        name="",
        sampling_value=0,
        payload=version.config_payload,
        agreement_overrides={},
        reset_setting_keys=(),
    )
    return SearchTextSource(version.task_id, config_version_id, config, dataset_version_id)


async def prepare_search_texts(db: AsyncSession, task_id: uuid.UUID | None = None) -> None:
    """Prepare every version a task has published or has now, and commit.

    Args:
        db: The test session; committed.
        task_id: The task, or ``None`` for every task.
    """
    await db.commit()
    now = select(Task.current_config_version_id, Task.dataset_version_id, Task.id)
    frozen = select(
        TaskRunCycle.config_version_id, TaskRunCycle.dataset_version_id, TaskRunCycle.task_id
    )
    pairs = {
        (config, dataset)
        for statement in (now, frozen)
        for config, dataset, owner in (await db.execute(statement)).all()
        if dataset is not None and task_id in (None, owner)
    }
    for config, dataset in sorted(pairs):
        await SearchTextWriter(db).fill(await source_of(db, config, dataset))


async def stored_texts(
    db: AsyncSession, config_version_id: uuid.UUID
) -> Mapping[uuid.UUID, tuple[str, int | None, str | None]]:
    """Return the text, the number and its kind of each item of a version, as committed now."""
    await db.commit()
    rows = await db.execute(
        select(
            TaskItemSearchText.dataset_item_id,
            TaskItemSearchText.search_text,
            TaskItemSearchText.summary_count,
            TaskItemSearchText.summary_count_kind,
        ).where(TaskItemSearchText.config_version_id == config_version_id)
    )
    return {item: (text, count, kind) for item, text, count, kind in rows}
