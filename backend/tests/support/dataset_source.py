"""A dataset item source the tests control (trial-rounds design D5, D9).

``ScriptedDatasetSource`` follows ``DatasetItemSource`` and nothing more, and keeps made-up
protected values next to its items, all starting with ``CANARY-GOLD-``: selecting and
publishing have no way to reach them, so finding one anywhere is a leak. The values are
plainly made up and hold no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetBinding, DatasetBlockReason

__all__ = ["GOLD", "ScriptedDatasetSource", "item_ids"]

GOLD = "CANARY-GOLD-"
"""How every protected value of the source starts."""


def item_ids(count: int) -> list[uuid.UUID]:
    """Return ``count`` new item identifiers."""
    return [uuid.uuid4() for _ in range(count)]


@dataclass
class ScriptedDatasetSource:
    """Gives every task the same dataset.

    Attributes:
        items: The identifiers ``item_ids`` gives, in this order.
        item_count: The count ``binding`` gives; the number of ``items`` when ``None``.
        block_reason: Why the dataset cannot be published now, if it cannot.
        test_items: Which items are marked as test data, a value no method gives.
        version_id: The dataset version.
    """

    items: Sequence[uuid.UUID]
    item_count: int | None = None
    block_reason: DatasetBlockReason | None = None
    test_items: frozenset[uuid.UUID] = frozenset()
    version_id: uuid.UUID = field(default_factory=uuid.uuid4)

    @property
    def protected(self) -> Mapping[uuid.UUID, dict[str, str]]:
        """What a real source holds about each item and must never give out."""
        return {
            item: {
                "answer": f"{GOLD}answer-{index}",
                "split": f"{GOLD}{'test' if item in self.test_items else 'train'}",
                "source_reference": f"{GOLD}row-{index}",
            }
            for index, item in enumerate(self.items)
        }

    async def binding(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID | None = None
    ) -> DatasetBinding | None:
        """Return the one dataset, or ``None`` for another version."""
        if version_id is not None and version_id != self.version_id:
            return None
        count = len(self.items) if self.item_count is None else self.item_count
        return DatasetBinding(self.version_id, count, self.block_reason)

    async def item_ids(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID
    ) -> Sequence[uuid.UUID]:
        """Return the identifiers in the source's own order."""
        return list(self.items)
