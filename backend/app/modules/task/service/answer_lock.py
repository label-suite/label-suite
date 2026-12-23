"""Why an annotator's answer cannot be written now (annotation-submission B8, D3).

``AnswerLockReader`` is the one place that says so, and the one place that puts the reasons in
order. #1319 adds an answer that is being reviewed and one that is settled here, and the steps
of a write stay as they are.
"""

import uuid
from dataclasses import dataclass
from typing import Literal

from app.modules.task.service.run_progress_reader import RunningRun

__all__ = ["AnswerLock", "AnswerLockReader", "AnswerTarget"]

type AnswerLock = Literal["round_closed"]
"""The reasons, the first one first: the run the item belongs to is over."""


@dataclass(frozen=True, slots=True)
class AnswerTarget:
    """The slot an answer is for and its run."""

    assignment_id: uuid.UUID
    run_id: uuid.UUID


class AnswerLockReader:
    """Says why an answer cannot be written, or that it can."""

    def reason(self, target: AnswerTarget, running: RunningRun | None) -> AnswerLock | None:
        """Return the first reason that holds, or ``None``.

        Args:
            target: The slot and its run.
            running: The task's run in progress; ``None`` when nothing is.
        """
        if running is None or running.id != target.run_id:
            return "round_closed"
        return None
