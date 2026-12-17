"""The annotator side of the annotation work (submission-tables design D4-D8).

``current_record`` is the one way an annotator reads their own answer of a slot: only the
slot's current assignee gets the record they wrote, and an abandoned record is returned to
nobody, so whoever takes a slot over starts blank (Hard Rule 6). Reviewers and project
leaders read through their own functions. The caller authorizes the request first.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository import AnnotationRecordRow, AnnotationWorkRepository

__all__ = ["current_record"]


async def current_record(
    db: AsyncSession,
    task_id: uuid.UUID,
    run_id: uuid.UUID,
    assignment_id: uuid.UUID,
    membership_id: uuid.UUID,
) -> AnnotationRecordRow | None:
    """Return the annotator's own live record of a slot assigned to them.

    Args:
        db: The caller's session; only read.
        task_id: The task.
        run_id: The slot's run.
        assignment_id: The slot.
        membership_id: The caller's annotator membership in the task, already authorized.

    Returns:
        The record, or ``None`` when the caller does not hold the slot or has no live
        record of it; an abandoned record is never returned.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
    """
    return await AnnotationWorkRepository(db).current_record(
        task_id, run_id, assignment_id, membership_id
    )
