"""Why a task's cycle cannot be closed: its reason and its conditions.

Going back to draft only takes a reason; completing takes none and needs
``official_conditions``. Pure functions; no problem carries a count, a name or the text sent
(Hard Rules 6 and 9).
"""

from collections.abc import Sequence

from app.modules.task.run_progress import ProgressCondition
from app.modules.task.schemas import CycleCloseReason, ProgressConditionKey
from app.modules.task.task_create_rules import ClosureProblemCode, CreateProblem

__all__ = ["REJECTION_REASON_MAX_LENGTH", "closure_condition_problems", "reason_problems"]

REJECTION_REASON_MAX_LENGTH = 500
"""The most code points of the reason a task goes back to draft, the blanks around it left out."""

_REASON_PATH = ("reason",)
_PROBLEM_CODES: dict[ProgressConditionKey, ClosureProblemCode] = {
    "assignedWork": "work_not_submitted",
    "submittedWork": "work_not_submitted",
    "reviewsFinalized": "reviews_not_final",
    "disputesResolved": "disputes_open",
    "exceptionsResolved": "exceptions_open",
    "qualityReady": "quality_not_ready",
}


def reason_problems(kind: CycleCloseReason, reason: str) -> list[CreateProblem]:
    """Return the first problem of the reason, or nothing.

    Args:
        kind: How the cycle is closed; completing takes no reason, not even blanks.
        reason: The reason as sent.
    """
    if kind == "completed":
        return [] if reason == "" else [CreateProblem(_REASON_PATH, "reason_not_allowed")]
    text = reason.strip()
    if len(text) > REJECTION_REASON_MAX_LENGTH:
        return [CreateProblem(_REASON_PATH, "too_long")]
    if "\x00" in text:
        return [CreateProblem(_REASON_PATH, "invalid_characters")]
    return []


def closure_condition_problems(listed: Sequence[ProgressCondition]) -> list[CreateProblem]:
    """Return one problem per condition that is not met, in order; the path is empty."""
    return [CreateProblem((), _PROBLEM_CODES[item.key]) for item in listed if not item.met]
