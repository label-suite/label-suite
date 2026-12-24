"""Whether another role in the task makes a submitted answer final (annotation-submission D3).

Spec 04-02 §儲存草稿與提交 第 14 條, Q83. A reviewer or a project leader sees the answers of others
once his own is submitted, so from then on he cannot change it. Only his own memberships decide,
and only by what they already store: their status and when it last changed.

A pure function on its own, because reading an item asks it as well and has no use for what else
can lock an answer. Nothing here says which role it was.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

__all__ = ["OtherRole", "final_by_role"]

_ENDED = frozenset({"disabled", "removed"})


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
