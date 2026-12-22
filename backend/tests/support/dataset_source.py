"""The task's own dataset with a fault the real one never has (trial-rounds design D5, D9).

``ScriptedDatasetSource`` reads the bound dataset like the shipped source and replaces what a
test sets: a withdrawn version, a count that no longer fits or items that do not match it.
"""

import dataclasses
import uuid
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetBinding, DatasetBlockReason
from app.modules.task.service.dataset_sources import BoundDatasetSource

__all__ = ["ScriptedDatasetSource"]


@dataclass
class ScriptedDatasetSource:
    """Gives every task its own dataset, except for what is set here.

    Attributes:
        item_count: The count ``binding`` gives instead of the real one.
        block_reason: Why the dataset cannot be published now.
        items: The identifiers ``item_ids`` gives instead of the real ones.
        missing: Whether the dataset is gone.
    """

    item_count: int | None = None
    block_reason: DatasetBlockReason | None = None
    items: Sequence[uuid.UUID] | None = None
    missing: bool = False

    async def binding(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID | None = None
    ) -> DatasetBinding | None:
        """Return the task's dataset with the count and the reason set here."""
        found = await BoundDatasetSource().binding(db, task_id, version_id)
        if found is None or self.missing:
            return None
        return dataclasses.replace(
            found,
            item_count=found.item_count if self.item_count is None else self.item_count,
            block_reason=self.block_reason or found.block_reason,
        )

    async def item_ids(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID
    ) -> Sequence[uuid.UUID]:
        """Return the identifiers set here, or the real ones."""
        if self.items is not None:
            return self.items
        return await BoundDatasetSource().item_ids(db, task_id, version_id)
