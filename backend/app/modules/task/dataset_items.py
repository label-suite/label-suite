"""What publishing may know about a task's dataset (system-design §資料集項目來源).

``DatasetItemSource`` is the only way drawing and publishing reach a dataset. It gives a
version, a count, the item identifiers and whether the dataset can be published now, and has
no place to put an answer, a split, a test-set mark, a source reference or any content: what
cannot be received cannot leak (Hard Rule 6). A unit test locks the names and types below, so
widening the interface is a decision, not an accident.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal, Protocol

from sqlalchemy.ext.asyncio import AsyncSession

__all__ = ["DatasetBinding", "DatasetBlockReason", "DatasetItemSource"]

DatasetBlockReason = Literal["not_sealed", "withdrawn", "incomplete_records"]
"""Why a dataset cannot be published now; it never says which record."""


@dataclass(frozen=True, slots=True)
class DatasetBinding:
    """The dataset version a task uses.

    Attributes:
        version_id: The dataset version.
        item_count: How many items it holds.
        block_reason: Why it cannot be published now; ``None`` when it can.
    """

    version_id: uuid.UUID
    item_count: int
    block_reason: DatasetBlockReason | None


class DatasetItemSource(Protocol):
    """Reads which items a task's dataset has; never writes."""

    async def binding(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID | None = None
    ) -> DatasetBinding | None:
        """Return the task's dataset, or ``None`` when it has none.

        Args:
            db: The caller's session; only read.
            task_id: The task.
            version_id: The version a publication cycle froze; ``None`` asks for the one the
                task is bound to now.
        """
        ...

    async def item_ids(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID
    ) -> Sequence[uuid.UUID]:
        """Return every item of a version ``binding`` gave, in the source's own order.

        Raises:
            LookupError: The task has no such version.
        """
        ...
