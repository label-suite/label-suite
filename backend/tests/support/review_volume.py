"""Very many review units in one run, for query plans and for measuring (#1327).

The rows are written in bulk the way submitting leaves them, but for the annotations themselves,
which nothing that assigns or counts reviews reads. Several slots share an item, so that a dry run
has items with many units too.
"""

import uuid
from collections.abc import Sequence

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskRun,
    TaskRunItem,
)
from tests.support.large_records import WHEN, write_rows

__all__ = ["add_large_reviews"]

_COUNTED = 10_000
"""From how many on PostgreSQL has to count the slots before the units are added.

Autovacuum may have counted the table while the slots were not committed yet. Taking it for almost
empty, the foreign key check goes through the whole run for every unit, which takes many minutes.
Smaller loads stay uncounted, as a new run is.
"""


async def add_large_reviews(
    db: AsyncSession, run_id: uuid.UUID, count: int, reviewers: Sequence[uuid.UUID | None]
) -> None:
    """Add ``count`` pending units to a run, on its items in turn, and commit.

    Args:
        db: The session; committed.
        run_id: The run, which has items.
        count: How many.
        reviewers: Who has them, in turn; ``None`` in it for nobody.
    """
    task_id = (await db.execute(select(TaskRun.task_id).where(TaskRun.id == run_id))).scalar_one()
    items = list(
        await db.scalars(
            select(TaskRunItem.dataset_item_id)
            .where(TaskRunItem.task_run_id == run_id)
            .order_by(TaskRunItem.list_position)
        )
    )
    slot = TaskAnnotationAssignment
    highest = await db.scalar(select(func.max(slot.slot_no)).where(slot.task_run_id == run_id)) or 0
    ids = [uuid.uuid4() for _ in range(count)]
    await write_rows(
        db,
        slot,
        (
            {
                "id": slot_id,
                "task_id": task_id,
                "task_run_id": run_id,
                "dataset_item_id": items[number % len(items)],
                "slot_no": highest + 1 + number // len(items),
                "created_at": WHEN,
                "updated_at": WHEN,
            }
            for number, slot_id in enumerate(ids)
        ),
    )
    await db.commit()
    if count >= _COUNTED and db.get_bind().dialect.name == "postgresql":
        await db.execute(text(f"ANALYZE {slot.__tablename__}"))
    await write_rows(
        db,
        AnnotationReviewUnit,
        (
            {
                "assignment_id": slot_id,
                "task_id": task_id,
                "run_id": run_id,
                "dataset_item_id": items[number % len(items)],
                "reviewer_membership_id": reviewers[number % len(reviewers)],
                "review_version": 0,
            }
            for number, slot_id in enumerate(ids)
        ),
    )
    await db.commit()
