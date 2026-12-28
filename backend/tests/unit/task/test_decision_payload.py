"""What is stored of a reviewer's unsent decisions, and what of it comes back (design D4)."""

import json
from typing import Any

import pytest

from app.modules.task.decision_payload import DraftDecision, RestoredDecisions, build, restorable

MARK, OTHER = "a" * 64, "b" * 64
ACCEPTED = DraftDecision("one", "accept", "", edited=False, answer_mark=MARK)
MODIFIED = DraftDecision("two", "modify", "太長", edited=True, answer_mark=MARK)


def test_only_the_five_keys_of_each_decision_are_stored() -> None:
    """The correction itself is not; one that was taken back is just not there."""
    assert build([ACCEPTED, MODIFIED]) == {
        "decisions": [
            {
                "output_key": "one",
                "decision": "accept",
                "reason": "",
                "edited": False,
                "answer_mark": MARK,
            },
            {
                "output_key": "two",
                "decision": "modify",
                "reason": "太長",
                "edited": True,
                "answer_mark": MARK,
            },
        ]
    }
    assert build([]) == {"decisions": []}


def test_what_is_stored_comes_back_while_the_answers_are_the_same() -> None:
    stored = json.loads(json.dumps(build([ACCEPTED, MODIFIED])))

    assert restorable(stored, {"one": MARK, "two": MARK}) == RestoredDecisions(
        (ACCEPTED, MODIFIED), 0
    )


def test_a_decision_on_an_answer_that_changed_is_counted_and_nothing_more() -> None:
    """Scenario: 只有改過的那一種要重新做."""
    stored = build([ACCEPTED, MODIFIED])

    assert restorable(stored, {"one": OTHER, "two": MARK}) == RestoredDecisions((MODIFIED,), 1)
    assert restorable(stored, {"one": OTHER, "two": OTHER}) == RestoredDecisions((), 2)


GOOD = build([ACCEPTED])["decisions"][0]


@pytest.mark.parametrize(
    "stored",
    [
        {},
        {"outputs": [{"reason": "an older form"}]},
        {"decisions": None},
        {"decisions": "x"},
        {"decisions": [None, "x", 1, []]},
        {"decisions": [{key: value for key, value in GOOD.items() if key != "reason"}]},
        {"decisions": [GOOD | {"decision": "approve"}]},
        {"decisions": [GOOD | {"decision": ["accept"]}]},
        {"decisions": [GOOD | {"edited": 1}]},
        {"decisions": [GOOD | {"answer_mark": None}]},
        {"decisions": [GOOD | {"output_key": ["one"]}]},
        {"decisions": [GOOD | {"output_key": "gone"}]},
    ],
)
def test_what_cannot_be_read_is_not_restored_and_no_fault(stored: dict[str, Any]) -> None:
    assert restorable(stored, {"one": MARK}) == RestoredDecisions((), 0)


def test_one_that_cannot_be_read_does_not_take_the_others_along() -> None:
    stored = {"decisions": [None, GOOD]}

    assert restorable(stored, {"one": MARK}) == RestoredDecisions((ACCEPTED,), 0)
