"""What a reviewer can do with a review unit: one of six branches, or review it.

Spec 04-02 §審核員視角的六個互斥分支; annotation-review-unit D6. The page, the shortcuts and
saving a draft all go by this one answer, so they never disagree. A pure function;
``service/review_viewer.py`` finds the facts. That somebody still has to annotate the item
himself is decided before any of this and is no branch.
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from app.modules.task.work_states import ReviewUnitState

__all__ = ["BranchFacts", "ReviewBranch", "ReviewViewer", "UnitBranch", "review_branch"]

UnitBranch = Literal[
    "reviewable",
    "arbitration",
    "ruled",
    "own_dispute",
    "finalized",
    "off_roster",
    "annotated",
    "not_assigned",
]
"""What can be done with a unit there is."""

ReviewBranch = Literal[
    "reviewable",
    "arbitration",
    "ruled",
    "own_dispute",
    "finalized",
    "off_roster",
    "empty",
    "annotated",
    "not_assigned",
]
"""``UnitBranch``, or ``empty`` when the annotator has not submitted anything."""


@dataclass(frozen=True, slots=True)
class ReviewViewer:
    """A reviewer as one task knows him.

    Attributes:
        user_id: The account. What he annotated, reviewed or ruled on goes by it.
        membership_id: His present membership. What is assigned to him goes by it.
        membership_ids: Every membership as a reviewer the account has or had in the task.
        on_roster: Whether he is on the roster now.
        can_arbitrate: Whether he is there as an arbiter.
    """

    user_id: uuid.UUID
    membership_id: uuid.UUID
    membership_ids: frozenset[uuid.UUID]
    on_roster: bool
    can_arbitrate: bool


@dataclass(frozen=True, slots=True)
class BranchFacts:
    """What the branch depends on.

    Attributes:
        state: How far the unit is; ``None`` when there is no unit yet.
        on_roster: Whether the reviewer is on the roster now.
        can_arbitrate: Whether he is on it as an arbiter.
        reviewed: Whether his account has sent a review of the unit, under any membership.
        is_own: Whether the unit is his present membership's.
    """

    state: ReviewUnitState | None
    on_roster: bool
    can_arbitrate: bool
    reviewed: bool
    is_own: bool


def _can_arbitrate(facts: BranchFacts) -> bool:
    may = facts.on_roster and facts.can_arbitrate
    return facts.state == "disputed" and may and not facts.reviewed


def _is_own_dispute(facts: BranchFacts) -> bool:
    his = facts.on_roster and facts.is_own
    return facts.state == "disputed" and his and facts.reviewed


_IN_ORDER: tuple[tuple[ReviewBranch, Callable[[BranchFacts], bool]], ...] = (
    ("arbitration", _can_arbitrate),
    ("own_dispute", _is_own_dispute),
    ("finalized", lambda facts: facts.state == "finalized"),
    ("off_roster", lambda facts: not facts.on_roster),
    ("empty", lambda facts: facts.state is None),
    ("not_assigned", lambda facts: not facts.is_own),
)


def review_branch(facts: BranchFacts) -> ReviewBranch:
    """Return the first branch that holds, ``reviewable`` when none does.

    Raises:
        RuntimeError: None holds although the unit is not pending: it is assigned and reviewed in
            a way that cannot be. Decisions must never be offered on such a unit.
    """
    for branch, holds in _IN_ORDER:
        if holds(facts):
            return branch
    if facts.state != "pending":
        raise RuntimeError("a unit that is open to its reviewer is not pending")
    return "reviewable"
