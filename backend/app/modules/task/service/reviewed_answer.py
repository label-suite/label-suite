"""The annotation under review: the only place where the review reads an answer (#1228).

It gives what the annotator submitted last and nothing he only saved: before the first submission
there is no unit, and afterwards a record is only ever submitted again. Whoever calls has decided
that the reviewer may see it (Hard Rule 6; security-agent-rules S4).
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository import AnnotationRecordRow, AnnotationWorkRepository

__all__ = ["AnnotationRecordRow", "reviewed_answer"]


async def reviewed_answer(
    db: AsyncSession, run_id: uuid.UUID, assignment_id: uuid.UUID
) -> AnnotationRecordRow:
    """Return the submitted record of a unit; nothing is locked.

    Args:
        db: The caller's session, in the transaction the unit was found in.
        run_id: The unit's run.
        assignment_id: The unit.

    Raises:
        LookupError: The unit has no submitted record; corrupt data.
        sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
    """
    record = await AnnotationWorkRepository(db).submitted_record(run_id, assignment_id)
    if record is None:
        raise LookupError("a review unit has no submitted annotation")
    return record
