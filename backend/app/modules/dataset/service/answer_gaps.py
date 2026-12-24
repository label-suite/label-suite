"""How many test records of a version have no answer, and where the first of them are.

For a refused publication only; who may be told the positions is the caller's to decide.
"""

import uuid
from dataclasses import dataclass, field

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.prepared_import import MAX_MISSING_ANSWER_ROWS
from app.modules.dataset.repository import AnswerGapRepository
from app.modules.dataset.service.whole_version import whole_version

__all__ = ["AnswerGaps", "version_answer_gaps"]


@dataclass(frozen=True)
class AnswerGaps:
    """The missing answers of a version; kept out of the ``repr``, they tell the test set.

    Attributes:
        total: How many test records have no answer.
        positions: The source file order and row of the first 50, both from 1; empty when
            they were not asked for.
    """

    total: int = field(repr=False)
    positions: tuple[tuple[int, int], ...] = field(repr=False)


async def version_answer_gaps(
    db: AsyncSession, version_id: uuid.UUID, *, with_positions: bool
) -> AnswerGaps:
    """Return the missing answers of a version.

    Args:
        db: The caller's session; only read.
        version_id: The version.
        with_positions: Whether to read the positions too; without it they are not selected.

    Raises:
        DatasetVersionGoneError: The version lost its content meanwhile.
    """
    gaps = AnswerGapRepository(db)
    async with whole_version(db, version_id):
        total = await gaps.total(version_id)
        positions = (
            await gaps.first_positions(version_id, MAX_MISSING_ANSWER_ROWS)
            if with_positions
            else ()
        )
    return AnswerGaps(total, tuple(positions))
