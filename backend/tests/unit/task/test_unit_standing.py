"""What holds for each item of a unit after each confirmation (final-exceptions E4)."""

import uuid
from typing import Any

import pytest

from app.modules.task.answer_settings import AnswerRules
from app.modules.task.dispute_items import Disputes
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository.resolutions import ResolutionRow
from app.modules.task.repository.rulings import VoteRow
from app.modules.task.service.unit_rulings import UnitRulings
from app.modules.task.taken_answers import NOT_RESOLVED

VOTES = tuple(uuid.UUID(int=number) for number in range(3))
OWN = {"value": {"spans": []}, "bypassed": False}


def _row(vote_id: uuid.UUID, batch_no: int, action: Any, answer: Any) -> ResolutionRow:
    return ResolutionRow(uuid.uuid4(), vote_id, batch_no, action, answer)


def _unit(*resolutions: ResolutionRow) -> UnitRulings:
    """Return a unit with an item an arbiter decided and two he left, one of another type."""
    ruled: tuple[Any, ...] = (("marks", "annotator"), ("marks", "neither"), ("label", "neither"))
    votes = [
        VoteRow(vote_id, kind, "CANARY", choice, "", "arbiter")
        for vote_id, (kind, choice) in zip(VOTES, ruled, strict=True)
    ]
    return UnitRulings(
        assignment_id=uuid.uuid4(),
        review_id=uuid.uuid4(),
        review_version=1,
        annotator=(),
        disputes=Disputes((), {}),
        votes=votes,
        rules=AnswerRules(OUTPUT_TYPE_CATALOG, {}, {}),
        resolutions=resolutions,
    )


def test_without_a_resolution_it_is_what_was_ruled() -> None:
    unit = _unit()

    assert unit.revision == 0
    assert unit.standing().choices == ("annotator", "neither", "neither")
    assert unit.standing().resolved == NOT_RESOLVED


def test_the_last_confirmation_holds_and_each_time_can_be_looked_at() -> None:
    """An answer of his own is in the row of the item he had opened, and holds for all of them."""
    unit = _unit(
        _row(VOTES[2], 1, "exclude", None),
        _row(VOTES[1], 2, "reviewer", None),
        _row(VOTES[0], 3, "custom", None),
        _row(VOTES[1], 3, "custom", OWN),
    )
    seen = [unit.standing(until) for until in (0, 1, 2, 3, None)]

    assert unit.revision == 3
    assert [each.choices for each in seen] == [
        ("annotator", "neither", "neither"),
        ("annotator", "neither", "exclude"),
        ("annotator", "reviewer", "exclude"),
        *[("custom", "custom", "exclude")] * 2,
    ]
    assert [sorted(each.resolved.items) for each in seen] == [[], [2], [1, 2], *[[0, 1, 2]] * 2]
    assert [dict(each.resolved.customs) for each in seen[:3]] == [{}, {}, {}]
    assert seen[3].resolved.customs == {"marks": {"kind": "marks", **OWN, "bypass_reason": ""}}


@pytest.mark.parametrize("text", ["CANARY"])
def test_a_key_is_not_in_a_repr(text: str) -> None:
    assert text not in repr(_unit(_row(VOTES[1], 1, "custom", {"value": text})))
