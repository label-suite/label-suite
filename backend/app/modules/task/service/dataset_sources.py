"""The dataset item source: the version a task is bound to, or the one its cycle froze.

It reads through the dataset module's service and hands on a version, a count, identifiers
and whether it can be published: the dataset module says whether an answer is missing as yes
or no, never where. ``answer_gap_problems`` is the one exception, for a refused publication.
A task without a dataset has none here either; the count declared when it was created is never
used in its place.
"""

import uuid
from collections.abc import Sequence

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.service import (
    VersionFacts,
    version_answer_gaps,
    version_facts,
    version_item_ids,
)
from app.modules.task.dataset_items import DatasetBinding, DatasetBlockReason, DatasetItemSource
from app.modules.task.repository import TaskCreationRepository
from app.modules.task.task_create_rules import CreateProblem

__all__ = [
    "BoundDatasetSource",
    "answer_gap_problems",
    "get_dataset_item_source",
    "total_item_count",
]


def _block_reason(facts: VersionFacts) -> DatasetBlockReason | None:
    if not facts.sealed:
        return "not_sealed"
    return "incomplete_records" if facts.has_missing_answers else None


class BoundDatasetSource:
    """Reads the imported dataset of a task; never writes."""

    async def binding(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID | None = None
    ) -> DatasetBinding | None:
        """Return the given version, or the one the task is bound to; ``None`` without one.

        Which version that is is asked again when it cannot be used: the files may have been
        replaced between the two reads. A version that was given is never swapped for another.
        """
        tasks = TaskCreationRepository(db)
        wanted = version_id or await tasks.dataset_version_of(task_id)
        facts = None if wanted is None else await version_facts(db, wanted)
        while version_id is None and facts is not None and not facts.sealed:
            now = await tasks.dataset_version_of(task_id)
            if now is None or now == wanted:
                break
            wanted, facts = now, await version_facts(db, now)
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


async def total_item_count(
    db: AsyncSession, source: DatasetItemSource, task_id: uuid.UUID
) -> int | None:
    """Return how many items the version a task is bound to has; ``None`` without a dataset."""
    found = await source.binding(db, task_id)
    return None if found is None else found.item_count


async def answer_gap_problems(
    db: AsyncSession, version_id: uuid.UUID, *, with_positions: bool
) -> list[CreateProblem]:
    """Return what a refused publication may say of the missing answers of a version.

    This tells which records are test data (spec 05-03 Q21), so it is called only for a
    project leader whose publication was refused with ``incomplete_records``, and its result
    goes into that response and nowhere else.

    Args:
        db: The caller's session; only read.
        version_id: The version the publication would use.
        with_positions: Whether the leader may be told where: not when they also annotate.

    Returns:
        The total, whose path ends with the number, then the first 50 positions by source
        file and row; empty when no answer is missing.
    """
    gaps = await version_answer_gaps(db, version_id, with_positions=with_positions)
    if gaps.total == 0:
        return []
    total = CreateProblem(("dataset", "missingAnswerTotal", gaps.total), "missing_answer_total")
    return [
        total,
        *(
            CreateProblem(("dataset", "files", ordinal, "records", row), "missing_answer")
            for ordinal, row in gaps.positions
        ),
    ]


def get_dataset_item_source() -> DatasetItemSource:
    """FastAPI dependency: the source publishing and the overview read."""
    return BoundDatasetSource()
