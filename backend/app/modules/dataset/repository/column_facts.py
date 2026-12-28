"""Reading what was counted of a version's columns when its files were imported.

Of a batch only the facts and the number of its records are selected. The classification, which
names the protected columns, is not, and no item is read.
"""

import uuid
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetImportBatch, DatasetVersion

__all__ = ["ColumnFactsRepository", "FileFactsRow"]


@dataclass(frozen=True)
class FileFactsRow:
    """One source file: how many records it has and its facts, ``None`` when never counted."""

    item_count: int
    facts: Any = field(repr=False)


class ColumnFactsRepository:
    """Reads the facts of sealed versions.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def sealed_files(self, version_id: uuid.UUID) -> list[FileFactsRow]:
        """Return the files of a sealed version in source order; none for any other version."""
        rows = await self._db.execute(
            select(DatasetImportBatch.item_count, DatasetImportBatch.public_column_facts)
            .join(DatasetVersion, DatasetVersion.id == DatasetImportBatch.dataset_version_id)
            .where(DatasetVersion.id == version_id, DatasetVersion.state == "sealed")
            .order_by(DatasetImportBatch.source_ordinal)
        )
        return [FileFactsRow(*row) for row in rows]
