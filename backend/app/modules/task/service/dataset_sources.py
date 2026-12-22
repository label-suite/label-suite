"""The dataset item sources there are until datasets can be imported (#1199).

``NoDatasetSource`` is the default: no task has a dataset, so nothing can be published, and
the count declared when the task was created is never used in its place.
``StandInDatasetSource`` is used while ``DATASET_SOURCE_STAND_IN_ENABLED`` is on, which only
the Lite tier allows: a made-up dataset that is a count and nothing else. Its identifiers are
name-based (UUID version 5) and follow from the task, so ``is_stand_in_version`` can tell its
publications from real ones, whose identifiers are random; #1199 finds and clears them that
way before the foreign keys to the dataset tables are added.
"""

import uuid
from collections.abc import Awaitable, Callable, Sequence

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.task.dataset_items import DatasetBinding, DatasetItemSource
from app.modules.task.repository import TaskSettingsRepository

__all__ = [
    "NoDatasetSource",
    "StandInDatasetSource",
    "dataset_item_source",
    "get_dataset_item_source",
    "is_stand_in_version",
]

_NAMESPACE = uuid.UUID("9d0c6d7e-5b0e-4f3b-8a51-0f6f1c7f1146")
"""The fixed namespace of every stand-in version."""


def _stand_in_version(task_id: uuid.UUID) -> uuid.UUID:
    return uuid.uuid5(_NAMESPACE, str(task_id))


def is_stand_in_version(task_id: uuid.UUID, version_id: uuid.UUID) -> bool:
    """Return whether ``version_id`` is the stand-in dataset of ``task_id``."""
    return version_id == _stand_in_version(task_id)


class NoDatasetSource:
    """The source while there is no dataset to read: no task has one."""

    async def binding(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID | None = None
    ) -> DatasetBinding | None:
        """Return ``None``."""
        return None

    async def item_ids(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID
    ) -> Sequence[uuid.UUID]:
        """Refuse: there is no version to read.

        Raises:
            LookupError: Always.
        """
        raise LookupError("the task has no dataset")


async def _declared_count(db: AsyncSession, task_id: uuid.UUID) -> object:
    """Return the record count stored in the task's configuration, whatever is there.

    A task written without one has no such key, so this reads the payload itself instead of
    ``StoredSettings.dataset_record_count``, which takes the key for granted.
    """
    row = await TaskSettingsRepository(db).find_settings(task_id)
    return None if row is None else row.config_payload.get("dataset_record_count")


class StandInDatasetSource:
    """A made-up dataset with as many items as the task declared, and no content.

    Args:
        declared_count: Reads what the task declared; from its configuration by default.
    """

    def __init__(
        self,
        *,
        declared_count: Callable[[AsyncSession, uuid.UUID], Awaitable[object]] = _declared_count,
    ) -> None:
        self._declared_count = declared_count

    async def binding(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID | None = None
    ) -> DatasetBinding | None:
        """Return the made-up dataset; ``None`` without a declared count or for another version."""
        own = _stand_in_version(task_id)
        if version_id is not None and version_id != own:
            return None
        count = await self._declared_count(db, task_id)
        if not isinstance(count, int) or isinstance(count, bool) or count < 1:
            return None
        return DatasetBinding(version_id=own, item_count=count, block_reason=None)

    async def item_ids(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID
    ) -> Sequence[uuid.UUID]:
        """Return the made-up identifiers; the n-th is the same whatever the count is.

        Raises:
            LookupError: The task has no made-up dataset of this version.
        """
        found = await self.binding(db, task_id, version_id)
        if found is None:
            raise LookupError("the task has no dataset of this version")
        return [uuid.uuid5(version_id, str(number)) for number in range(1, found.item_count + 1)]


def dataset_item_source(settings: Settings) -> DatasetItemSource:
    """Return the source ``settings`` selects."""
    if settings.dataset_source_stand_in_enabled:
        return StandInDatasetSource()
    return NoDatasetSource()


def get_dataset_item_source(request: Request) -> DatasetItemSource:
    """FastAPI dependency: the source this deployment uses."""
    settings: Settings = request.app.state.settings
    return dataset_item_source(settings)
