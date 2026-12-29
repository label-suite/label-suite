"""Why an answer cannot be changed, and which reason comes first (annotation-answer-lock D1, D2).

``first_lock`` is the one place that puts the reasons in order (spec 04-02 §作答被鎖住的兩種情況
第 3、14、16 條). It takes yes and no only and returns one word: two facts instead of one word would
tell the annotator of a dry run that the answer is settled (Hard Rule 6).

``final_by_role`` is one of the facts (§儲存草稿與提交 第 14 條, Q83). A reviewer or a project
leader sees the answers of others once his own is submitted, so from then on he cannot change it.
Only his own memberships decide, and only by what they already store: their status and when it last
changed. It does not say which role it was.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from app.modules.task.work_states import RunType

__all__ = ["AnswerLock", "LockFacts", "OtherRole", "final_by_role", "first_lock"]

type AnswerLock = Literal["finalized", "round_closed", "in_review", "submission_final"]
"""The reasons, the first one first.

The unit of the official run is settled; the run the item belongs to is over; a review was sent,
also when that settled a unit of a dry run; or the answer was submitted and its author has also
been reviewing or leading the task since then.
"""

_ENDED = frozenset({"disabled", "removed"})


@dataclass(frozen=True, slots=True)
class LockFacts:
    """All that decides whether an answer can be changed.

    Attributes:
        run_type: The stage its item belongs to.
        is_running: Whether the item's run is in progress.
        is_submitted: Whether the answer was submitted; without that nothing of a review counts.
        is_reviewed: Whether a review of it was sent.
        is_finalized: Whether its unit is settled.
        is_final_by_role: Whether another role of its author makes it final once submitted.
    """

    run_type: RunType
    is_running: bool
    is_submitted: bool
    is_reviewed: bool
    is_finalized: bool
    is_final_by_role: bool


@dataclass(frozen=True, slots=True)
class OtherRole:
    """A role other than annotator that the same account has or had in the task.

    Attributes:
        status: Its membership status.
        changed_at: When that status last changed.
    """

    status: str
    changed_at: datetime


def final_by_role(others: Sequence[OtherRole], submitted_at: datetime | None) -> bool:
    """Return whether one of these roles was active at some time since the first submission.

    A role that was disabled before the submission and removed after it counts too: its row only
    has the time of the removal. That locks an answer too many and never one too few.

    Args:
        others: The account's reviewer and project-leader roles in the task.
        submitted_at: When the answer was first submitted; ``None`` before that. Then the
            question is whether it will be final once it is submitted now.
    """
    return any(
        role.status == "active"
        or (role.status in _ENDED and submitted_at is not None and role.changed_at >= submitted_at)
        for role in others
    )


def first_lock(facts: LockFacts) -> AnswerLock | None:
    """Return the first reason that holds, or ``None`` when the answer can be changed."""
    if facts.is_submitted and facts.is_finalized and facts.run_type == "official_run":
        return "finalized"
    if not facts.is_running:
        return "round_closed"
    if not facts.is_submitted:
        return None
    if facts.is_reviewed or facts.is_finalized:
        return "in_review"
    return "submission_final" if facts.is_final_by_role else None
