"""Work on very many items, for ``annotation_volume.py`` and what is measured with it.

The rows are written in bulk the way saving and submitting leave them. The content is made up and
holds no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import and_, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskRunItem,
)
from app.modules.task.work_states import AnnotationRecordStatus
from tests.support.annotation_work import made_up

__all__ = ["LARGE_ANSWER", "WHEN", "add_large_records", "all_but", "write_rows"]

WHEN = datetime(2026, 12, 22, 9, 0, tzinfo=UTC)
_CHUNK = 10_000
LARGE_ANSWER = made_up("made up " * 70)
"""An answer of about 600 bytes, so that a read that touches it shows."""


def _chunks(rows: Iterator[dict[str, Any]]) -> Iterator[list[dict[str, Any]]]:
    chunk: list[dict[str, Any]] = []
    for row in rows:
        chunk.append(row)
        if len(chunk) == _CHUNK:
            yield chunk
            chunk = []
    if chunk:
        yield chunk


async def write_rows(db: AsyncSession, model: Any, rows: Iterator[dict[str, Any]]) -> None:
    """Insert very many rows in chunks; the caller commits."""
    connection = await db.connection()
    for chunk in _chunks(rows):
        await connection.execute(insert(model.__table__), chunk)


def _ten(position: int) -> AnnotationRecordStatus | None:
    """Return what was done with a place: of ten, four are submitted and one is a draft."""
    place = (position - 1) % 10
    return "submitted" if place < 4 else "saved" if place == 4 else None


def all_but(last: int) -> Callable[[int], AnnotationRecordStatus | None]:
    """Return what was done when only the item at the place ``last`` is not submitted."""
    return lambda place: None if place == last else "submitted"


async def add_large_records(
    db: AsyncSession,
    run_id: uuid.UUID,
    done: Callable[[int], AnnotationRecordStatus | None] = _ten,
    *,
    history: bool = True,
) -> None:
    """Let everybody work on a run nobody touched yet, and commit; each did one thing per item, and
    nobody has the reviews.

    Args:
        db: The session; committed.
        run_id: The run.
        done: What was done with the item at each place in the list, from 1; ``None`` for one
            that was not started.
        history: Whether the history tells it, too; without it the caller writes its own.
    """
    slots = await db.execute(
        select(
            TaskAnnotationAssignment.id,
            TaskAnnotationAssignment.task_id,
            TaskAnnotationAssignment.assignee_membership_id,
            TaskAnnotationAssignment.dataset_item_id,
            TaskRunItem.list_position,
        )
        .join(
            TaskRunItem,
            and_(
                TaskRunItem.task_run_id == TaskAnnotationAssignment.task_run_id,
                TaskRunItem.dataset_item_id == TaskAnnotationAssignment.dataset_item_id,
            ),
        )
        .where(TaskAnnotationAssignment.task_run_id == run_id)
    )
    touched = [(*row, done(row.list_position)) for row in slots if done(row.list_position)]
    await write_rows(
        db,
        AnnotationRecord,
        (
            {
                "id": uuid.uuid4(),
                "task_id": task_id,
                "run_id": run_id,
                "assignment_id": slot,
                "author_membership_id": holder,
                "answer_payload": LARGE_ANSWER,
                "version": 1,
                "status": status,
                "saved_at": WHEN,
                "submitted_at": WHEN if status == "submitted" else None,
            }
            for slot, task_id, holder, _, _, status in touched
        ),
    )
    await write_rows(
        db,
        AnnotationReviewUnit,
        (
            {
                "assignment_id": slot,
                "task_id": task_id,
                "run_id": run_id,
                "dataset_item_id": item,
                "reviewer_membership_id": None,
                "review_version": 0,
            }
            for slot, task_id, _, item, _, status in touched
            if status == "submitted"
        ),
    )
    told = touched if history else []
    await write_rows(
        db,
        AnnotationHistoryEvent,
        (
            {
                "id": uuid.uuid4(),
                "task_id": task_id,
                "run_id": run_id,
                "assignment_id": slot,
                "event_no": 1,
                "actor_membership_id": holder,
                "actor_task_role": "annotator",
                "action": "submitted" if status == "submitted" else "draft_saved",
                "reason": "",
                "result_snapshot": LARGE_ANSWER if status == "submitted" else None,
                "occurred_at": WHEN,
            }
            for slot, task_id, holder, _, _, status in told
        ),
    )
    await db.commit()
