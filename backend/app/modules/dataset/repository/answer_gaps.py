"""Which test records have no answer; the only query that selects how many or which.

That tells the test set apart, so it is asked only for a publication that was refused
because of it (spec 05-03 Q21; Hard Rule 6). Every other query asks whether there is one.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetImportBatch

__all__ = ["AnswerGapRepository"]


class AnswerGapRepository:
    """Reads the missing answers of one version.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def total(self, version_id: uuid.UUID) -> int:
        """Return how many test records of the version have no answer."""
        total = await self._db.scalar(
            select(func.coalesce(func.sum(DatasetImportBatch.missing_answer_count), 0)).where(
                DatasetImportBatch.dataset_version_id == version_id
            )
        )
        return int(total or 0)

    async def first_positions(self, version_id: uuid.UUID, limit: int) -> list[tuple[int, int]]:
        """Return the source file order and row of the first of them, at most ``limit``.

        A batch keeps its first 50 rows, so ``limit`` may not be more than that.
        """
        batches = await self._db.execute(
            select(DatasetImportBatch.source_ordinal, DatasetImportBatch.missing_answer_rows)
            .where(
                DatasetImportBatch.dataset_version_id == version_id,
                DatasetImportBatch.missing_answer_count > 0,
            )
            .order_by(DatasetImportBatch.source_ordinal)
        )
        found = [(ordinal, row) for ordinal, rows in batches for row in rows]
        return found[:limit]
