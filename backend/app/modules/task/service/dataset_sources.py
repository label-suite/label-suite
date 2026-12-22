"""The dataset item source: the version a task is bound to, or the one its cycle froze.

It reads through the dataset module's service and hands on a version, a count, identifiers
and whether it can be published: the dataset module says whether an answer is missing as yes
or no, never where. A task without a dataset has none here either; the count declared when it
was created is never used in its place.
"""

import uuid
from collections.abc import Sequence

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.service import VersionFacts, version_facts, version_item_ids
from app.modules.task.dataset_items import DatasetBinding, DatasetBlockReason, DatasetItemSource
from app.modules.task.repository import TaskCreationRepository

__all__ = ["BoundDatasetSource", "get_dataset_item_source"]


def _block_reason(facts: VersionFacts) -> DatasetBlockReason | None:
    if not facts.sealed:
        return "not_sealed"
    return "incomplete_records" if facts.has_missing_answers else None


class BoundDatasetSource:
    """Reads the imported dataset of a task; never writes."""

    async def binding(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID | None = None
    ) -> DatasetBinding | None:
        """Return the given version, or the one the task is bound to; ``None`` without one."""
        wanted = version_id or await TaskCreationRepository(db).dataset_version_of(task_id)
        facts = None if wanted is None else await version_facts(db, wanted)
        if wanted is None or facts is None:
            return None
        return DatasetBinding(wanted, facts.item_count, _block_reason(facts))

    async def item_ids(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID
    ) -> Sequence[uuid.UUID]:
        """Return the version's items by source file and row.

        Raises:
            LookupError: There is no such version, or it has no item.
        """
        found = await version_item_ids(db, version_id)
        if not found:
            raise LookupError("the task has no dataset of this version")
        return found


def get_dataset_item_source() -> DatasetItemSource:
    """FastAPI dependency: the source publishing and the overview read."""
    return BoundDatasetSource()
