"""Why an annotator's answer cannot be written now (annotation-submission B8, D3).

``AnswerLockReader`` is the one place that says so, and the one place that puts the reasons in
order. #1319 adds an answer that is being reviewed and one that is settled here, and the steps
of a write stay as they are.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from app.modules.task.answer_lock_rules import OtherRole, final_by_role
from app.modules.task.repository import AnnotationRecordRow
from app.modules.task.service.run_progress_reader import RunningRun

__all__ = ["AnswerLock", "AnswerLockReader", "AnswerTarget"]

type AnswerLock = Literal["round_closed", "submission_final"]
"""The reasons, the first one first.

The run the item belongs to is over; or the answer was submitted and its author has also been
reviewing or leading the task since then.
"""


@dataclass(frozen=True, slots=True)
class AnswerTarget:
    """The slot an answer is for and its run."""

    assignment_id: uuid.UUID
    run_id: uuid.UUID


class AnswerLockReader:
    """Says why an answer cannot be written, or that it can."""

    def reason(
        self,
        target: AnswerTarget,
        running: RunningRun | None,
        record: AnnotationRecordRow | None,
        others: Sequence[OtherRole],
    ) -> AnswerLock | None:
        """Return the first reason that holds, or ``None``.

        Args:
            target: The slot and its run.
            running: The task's run in progress; ``None`` when nothing is.
            record: The slot's live record, or ``None``.
            others: The other roles its author has or had in the task.
        """
        if running is None or running.id != target.run_id:
            return "round_closed"
        if record is not None and record.status == "submitted":
            return "submission_final" if final_by_role(others, record.submitted_at) else None
        return None
