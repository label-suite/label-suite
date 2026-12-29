"""What a reviewer can do with a unit (spec review-workspace "一個單位只落在一種畫面"; design D6).

The order is that of spec 04-02 §審核員視角的六個互斥分支: the first that holds. Who may rule is
only taken over here from ``repository/arbitration_rules.py``; every combination of what that
rests on is in ``test_arbitration_rules.py``.
"""

import itertools
import typing

import pytest

from app.modules.task.review_branch import (
    NO_DISPUTE,
    BranchFacts,
    DisputeStanding,
    ReviewBranch,
    UnitBranch,
    review_branch,
)
from app.modules.task.work_states import ReviewUnitState

STATES: tuple[ReviewUnitState | None, ...] = (None, "pending", "disputed", "finalized")
FLAGS = (False, True)


def _facts(
    state: ReviewUnitState | None,
    *,
    on_roster: bool = True,
    is_own: bool = True,
    **standing: bool,
) -> BranchFacts:
    plain = {name: False for name in DisputeStanding.__dataclass_fields__}
    return BranchFacts(state, on_roster, is_own, DisputeStanding(**plain | standing))


def _expected(facts: BranchFacts) -> list[ReviewBranch]:
    """Return the branches whose condition in the spec holds, in its order."""
    disputed, his = facts.state == "disputed", facts.standing
    held: list[tuple[ReviewBranch, bool]] = [
        ("arbitration", disputed and his.can_rule),
        ("ruled", disputed and his.sees_ruling),
        ("own_dispute", disputed and his.reviewed and facts.on_roster and facts.is_own),
        ("finalized", facts.state == "finalized"),
        ("off_roster", not facts.on_roster),
        ("empty", facts.state is None),
        ("annotated", disputed and his.annotated and not facts.is_own),
        ("not_assigned", not facts.is_own),
    ]
    return [branch for branch, holds in held if holds]


ALL = [
    _facts(
        state,
        on_roster=on_roster,
        is_own=is_own,
        reviewed=reviewed,
        annotated=annotated,
        can_rule=can_rule,
        sees_ruling=sees_ruling,
    )
    for state in STATES
    for on_roster, is_own, reviewed, annotated, can_rule, sees_ruling in itertools.product(
        FLAGS, repeat=6
    )
]


@pytest.mark.parametrize("facts", ALL, ids=str)
def test_the_first_branch_that_holds_is_taken(facts: BranchFacts) -> None:
    """Scenario: 判斷的順序, every combination."""
    expected = _expected(facts)
    if not expected and facts.state != "pending":
        with pytest.raises(RuntimeError, match="not pending"):
            review_branch(facts)
        return

    assert review_branch(facts) == (expected[0] if expected else "reviewable")


def test_a_reviewer_who_was_removed_and_joined_again_only_looks() -> None:
    """The unit is his former membership's, and the account has reviewed it (04-02 Q92, S332)."""
    facts = _facts("disputed", reviewed=True, is_own=False)

    assert review_branch(facts) == "not_assigned"


def test_whoever_annotated_a_dispute_is_told_that_and_not_that_it_is_somebody_elses() -> None:
    """Scenario: 標記員不能仲裁自己標的單位 (04-02 Q122); off the roster he is told of that."""
    assert review_branch(_facts("disputed", annotated=True, is_own=False)) == "annotated"
    off = _facts("disputed", annotated=True, is_own=False, on_roster=False)
    assert review_branch(off) == "off_roster"


def test_an_empty_unit_comes_before_one_of_somebody_else_and_after_leaving_the_roster() -> None:
    assert review_branch(_facts(None, is_own=False)) == "empty"
    assert review_branch(_facts(None, is_own=False, on_roster=False)) == "off_roster"


def test_nothing_that_was_reviewed_is_ever_open_to_decisions() -> None:
    """A unit that is his but has moved on without him is a fault and no card to decide on."""
    with pytest.raises(RuntimeError, match="not pending"):
        review_branch(_facts("disputed"))


def test_every_branch_but_the_empty_one_can_be_a_unit() -> None:
    everything = set(typing.get_args(ReviewBranch))

    assert everything - set(typing.get_args(UnitBranch)) == {"empty"}
    assert {review_branch(facts) for facts in ALL if _expected(facts)} | {
        "reviewable"
    } == everything


def test_without_a_dispute_nobody_stands_in_any_way_to_one() -> None:
    assert review_branch(BranchFacts("pending", True, True, NO_DISPUTE)) == "reviewable"
