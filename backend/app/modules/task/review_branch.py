"""What a reviewer can do with a review unit: one of eight branches, or review it.

Spec 04-02 §審核員視角的六個互斥分支; annotation-review-unit D6. The page, the shortcuts and
saving a draft all go by this one answer, so they never disagree. A pure function;
``service/review_viewer.py`` finds the facts, and who may rule is one of them: only
``repository/arbitration_rules.py`` says that. That somebody still has to annotate the item
himself is decided before any of this and is no branch.
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from app.modules.task.work_states import ReviewUnitState

__all__ = [
    "NO_DISPUTE",
    "BranchFacts",
    "DisputeStanding",
    "ReviewBranch",
    "ReviewViewer",
    "UnitBranch",
    "review_branch",
]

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
        annotator_membership_ids: The same as an annotator.
        on_roster: Whether he is on the roster now.
        can_arbitrate: Whether he is there as an arbiter.
    """

    user_id: uuid.UUID
    membership_id: uuid.UUID
    membership_ids: frozenset[uuid.UUID]
    annotator_membership_ids: frozenset[uuid.UUID]
    on_roster: bool
    can_arbitrate: bool


@dataclass(frozen=True, slots=True)
class DisputeStanding:
    """How a reviewer stands to a unit in dispute, as ``arbitration_rules`` tells it.

    Attributes:
        reviewed: Whether his account has sent a review of the unit, under any membership.
        annotated: Whether he is an arbiter who cannot rule because he annotated it.
        can_rule: Whether he can rule on it now.
        sees_ruling: Whether somebody ruled on it and he may look at that as an arbiter does.
    """

    reviewed: bool
    annotated: bool
    can_rule: bool
    sees_ruling: bool


NO_DISPUTE = DisputeStanding(reviewed=False, annotated=False, can_rule=False, sees_ruling=False)
"""How everybody stands to a unit that is not in dispute."""


@dataclass(frozen=True, slots=True)
class BranchFacts:
    """What the branch depends on.

    Attributes:
        state: How far the unit is; ``None`` when there is no unit yet.
        on_roster: Whether the reviewer is on the roster now.
        is_own: Whether the unit is his present membership's.
        standing: How he stands to it; it only counts while the unit is in dispute.
    """

    state: ReviewUnitState | None
    on_roster: bool
    is_own: bool
    standing: DisputeStanding


def _is_own_dispute(facts: BranchFacts) -> bool:
    return _disputed(facts).reviewed and facts.on_roster and facts.is_own


def _disputed(facts: BranchFacts) -> DisputeStanding:
    return facts.standing if facts.state == "disputed" else NO_DISPUTE


_IN_ORDER: tuple[tuple[ReviewBranch, Callable[[BranchFacts], bool]], ...] = (
    ("arbitration", lambda facts: _disputed(facts).can_rule),
    ("ruled", lambda facts: _disputed(facts).sees_ruling),
    ("own_dispute", _is_own_dispute),
    ("finalized", lambda facts: facts.state == "finalized"),
    ("off_roster", lambda facts: not facts.on_roster),
    ("empty", lambda facts: facts.state is None),
    ("annotated", lambda facts: _disputed(facts).annotated and not facts.is_own),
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
