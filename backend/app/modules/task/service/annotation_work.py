"""The annotator side of the annotation work (submission-tables design D4-D8).

``AnnotatorWorkRelease`` is the membership-lapse handler of an annotator: when the
membership is disabled or removed it locks the slots the annotator holds in an open
cycle, abandons their drafts (the author is kept) and sends every slot without a
submitted record back to unassigned; a submitted slot keeps its assignee. It runs in the
member change's transaction and session and never commits; another role's lapse is
ignored without a query. It writes no history event, audit record or activity time.

``current_record`` is the one way an annotator reads their own answer of a slot: only the
slot's current assignee gets the record they wrote, and an abandoned record is returned to
nobody, so whoever takes a slot over starts blank (Hard Rule 6). Reviewers and project
leaders read through their own functions. The caller authorizes the request first.
"""

from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository import AnnotationRecordRow, AnnotationWorkRepository

if TYPE_CHECKING:
    from app.modules.task.service.member_lapse import MembershipLapse

__all__ = ["AnnotatorWorkRelease", "current_record"]


class AnnotatorWorkRelease:
    """Releases a lapsed annotator's unsubmitted work; a ``MembershipLapseHandler``."""

    async def release(self, db: AsyncSession, lapse: MembershipLapse) -> None:
        """Lock, abandon and unassign the annotator's open work in the caller's transaction.

        Disabling and removing are handled alike. The slots are locked before anything is
        written, so a submission that commits while the lock is awaited is kept.

        Args:
            db: The member change's session; written but never committed or rolled back.
            lapse: The membership that lapsed; only an ``annotator`` one is acted on.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: A statement failed; the member change rolls
                back as a whole.
        """
        if lapse.task_role != "annotator":
            return
        work = AnnotationWorkRepository(db)
        await work.lock_held_assignments(lapse.task_id, lapse.membership_id)
        await work.abandon_drafts(lapse.task_id, lapse.membership_id, lapse.at)
        await work.release_unsubmitted(lapse.task_id, lapse.membership_id, lapse.at)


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
