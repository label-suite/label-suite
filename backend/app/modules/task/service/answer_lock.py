"""Why an annotator's answer cannot be changed now (annotation-answer-lock D1, D3).

``AnswerLockReader`` is the one place that says so, for a write and for a read. It takes yes and no
and nothing of the answer, because the reads of the workspace come through here and must not reach
one (``tests/lint/test_annotation_list_readers.py``). Which reason comes first is told by
``first_lock``.
"""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.modules.task.answer_lock_rules import AnswerLock, LockFacts, first_lock
from app.modules.task.errors import (
    AnnotationFinalizedError,
    AnnotationInReviewError,
    AnnotationRoundClosedError,
    AnnotationSubmissionFinalError,
)
from app.modules.task.service.review_facts import review_lock
from app.modules.task.work_states import RunType

__all__ = ["LOCK_REFUSALS", "AnswerLockReader", "LockTarget"]

LOCK_REFUSALS: Mapping[AnswerLock, type[AppError]] = {
    "finalized": AnnotationFinalizedError,
    "round_closed": AnnotationRoundClosedError,
    "in_review": AnnotationInReviewError,
    "submission_final": AnnotationSubmissionFinalError,
}
"""What a write of a locked answer is refused with; each says the reason and nothing else."""


@dataclass(frozen=True, slots=True)
class LockTarget:
    """An answer, by what its own side knows of it.

    Attributes:
        assignment_id: Its slot. Another round or cycle has another one, and so has everybody else
            who annotates the item, so no lock reaches further than this answer.
        run_type: The stage the item belongs to.
        is_running: Whether the item's run is in progress.
        is_submitted: Whether the answer was submitted.
        is_final_by_role: Whether another role of its author makes it final once submitted.
    """

    assignment_id: uuid.UUID
    run_type: RunType
    is_running: bool
    is_submitted: bool
    is_final_by_role: bool


class AnswerLockReader:
    """Says why an answer cannot be changed, or that it can."""

    async def reason(self, db: AsyncSession, target: LockTarget) -> AnswerLock | None:
        """Return the first reason that holds, or ``None``.

        The review is read in a statement of its own. A write has to have locked the slot before
        it calls this: whoever sends a review locks the slot as well (``lock_for_review``), and
        PostgreSQL would not show a review that was committed while an earlier statement waited.
        An answer that was never submitted has no unit, so nothing is asked then.

        Args:
            db: The caller's session, in his transaction.
            target: The answer.

        Raises:
            Exception: Whatever the read raises, unchanged; it never counts as "not locked".
        """
        is_reviewed = is_finalized = False
        if target.is_submitted:
            review = await review_lock(db, target.assignment_id)
            is_reviewed, is_finalized = review.reviewed, review.finalized
        return first_lock(
            LockFacts(
                run_type=target.run_type,
                is_running=target.is_running,
                is_submitted=target.is_submitted,
                is_reviewed=is_reviewed,
                is_finalized=is_finalized,
                is_final_by_role=target.is_final_by_role,
            )
        )
