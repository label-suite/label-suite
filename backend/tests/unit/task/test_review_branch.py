"""What a reviewer can do with a unit (spec review-workspace "六個分支恰一個成立"; design D6).

The order is that of spec 04-02 §審核員視角的六個互斥分支: the first that holds.
"""

import itertools
import typing

import pytest

from app.modules.task.review_branch import BranchFacts, ReviewBranch, UnitBranch, review_branch
from app.modules.task.work_states import ReviewUnitState

STATES: tuple[ReviewUnitState | None, ...] = (None, "pending", "disputed", "finalized")
FLAGS = (False, True)


def _facts(
    state: ReviewUnitState | None,
    *,
    on_roster: bool = True,
    can_arbitrate: bool = False,
    reviewed: bool = False,
    is_own: bool = True,
) -> BranchFacts:
    return BranchFacts(
        state=state,
        on_roster=on_roster,
        can_arbitrate=can_arbitrate,
        reviewed=reviewed,
        is_own=is_own,
    )


def _expected(facts: BranchFacts) -> list[ReviewBranch]:
    """Return the branches whose condition in the spec holds, in its order."""
    disputed = facts.state == "disputed"
    held: list[tuple[ReviewBranch, bool]] = [
        (
            "arbitration",
            disputed and facts.on_roster and facts.can_arbitrate and not facts.reviewed,
        ),
        ("own_dispute", disputed and facts.reviewed and facts.on_roster and facts.is_own),
        ("finalized", facts.state == "finalized"),
        ("off_roster", not facts.on_roster),
        ("empty", facts.state is None),
        ("not_assigned", not facts.is_own),
    ]
    return [branch for branch, holds in held if holds]


ALL = [
    BranchFacts(state, on_roster, can_arbitrate, reviewed, is_own)
    for state in STATES
    for on_roster, can_arbitrate, reviewed, is_own in itertools.product(FLAGS, repeat=4)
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
    facts = _facts("disputed", can_arbitrate=True, reviewed=True, is_own=False)

    assert review_branch(facts) == "not_assigned"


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
    # What a ruling and one's own annotation of the unit decide comes with the rules (3.1).
    assert {review_branch(facts) for facts in ALL if _expected(facts)} | {
        "reviewable",
        "ruled",
        "annotated",
    } == everything
