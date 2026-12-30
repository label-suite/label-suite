"""What becomes of a review (spec review-submission "結果由平台判斷", "沒做完的送不出去而且一次
說完"; annotation-review-submission D2).

``tests/contracts/review_outcome_cases.json`` has the reviews and what is expected; the browser
runs the same list. What is stored of a review is only told here.
"""

import copy
from itertools import product
from typing import Any

import pytest

from app.modules.task.answer_check import AnsweredItem, SentOutput
from app.modules.task.answer_diff import Output
from app.modules.task.review_outcome import ReviewOutcome, SentDecision, review_outcome
from tests.unit.task.test_answer_check import CASES as SHARED
from tests.unit.task.test_answer_check import _invented, _item, _made_up, _rules
from tests.unit.task.test_review_outcome_cases import CASES

BY_NAME = {case["name"]: case for case in CASES}
TOLD = {"modify": "modified", "bypass": "bypassed"}


def _stored(answer: dict[str, Any]) -> dict[str, Any]:
    """Return an answer of the shared list as it is stored."""
    return {
        "kind": answer["outputType"],
        "value": answer["value"],
        "bypassed": answer["bypassed"],
        "bypass_reason": answer["bypassReason"],
    }


def _sent(each: dict[str, Any]) -> SentDecision:
    return SentDecision(
        decision=each["decision"],
        reason=each["reason"],
        answer=SentOutput(
            each["outputType"], each["value"], each["bypassed"], each["bypassReason"]
        ),
    )


def _outcome(case: dict[str, Any]) -> ReviewOutcome:
    annotator: list[Output] = [_stored(each) for each in case["annotator"]]
    return review_outcome(
        [_sent(each) for each in case["sent"]],
        annotator,
        _rules(SHARED["tasks"][case["task"]], _made_up()),
        _item(SHARED["items"][case["item"]]),
    )


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_every_case_of_the_shared_list(case: dict[str, Any]) -> None:
    """Scenario: 兩邊跑同一份案例, the platform's side."""
    before = copy.deepcopy(case)

    outcome = _outcome(case)

    assert [(each.field, each.code) for each in outcome.problems] == [
        (each["field"], each["code"]) for each in case["problems"]
    ]
    if case["result"] is None:
        assert (outcome.payload, outcome.events) == ({}, ())
        assert (outcome.settled, outcome.dispute_count) == (False, 0)
    else:
        assert outcome.settled is (case["result"]["state"] == "finalized")
        assert outcome.dispute_count == case["result"]["disputeCount"]
    assert case == before
    assert "CANARY" not in repr(outcome)


def test_everything_that_keeps_a_review_from_being_sent_is_said() -> None:
    """Scenario: 每一種擋下的原因."""
    outcome = _outcome(BY_NAME["everything that is wrong is said at once"])

    assert [(each.field, each.code) for each in outcome.problems] == [
        ("outputs.0", "decision_required"),
        ("outputs.1", "answer_required"),
        ("outputs.2", "answer_unchanged"),
    ]


def test_what_is_stored_is_whole_and_in_the_order_of_the_settings() -> None:
    """Every output type has its decision, reason and answer, and whether that was changed."""
    case = copy.deepcopy(BY_NAME["one of three changed is enough for a dispute"])
    label, score, tags = case["annotator"]
    case["sent"][0]["reason"] = "a reason from before it was accepted"
    changed = _stored(case["sent"][1])
    case["sent"].reverse()

    outcome = _outcome(case)

    assert outcome.payload == {
        "outputs": [
            _entry("single_label", "accept", "", answer=_stored(label)),
            _entry("single_dimension", "modify", "CANARY-reason", answer=changed, changed=True),
            _entry("sequence_tagging", "accept", "", answer=_stored(tags)),
        ]
    }
    assert changed != _stored(score)
    assert outcome.snapshot == {"outputs": [_stored(label), changed, _stored(tags)]}
    assert [
        (each.output_key, each.action, each.reason, each.answer_changed) for each in outcome.events
    ] == [
        ("single_label", "accepted", "", False),
        ("sequence_tagging", "accepted", "", False),
        ("single_dimension", "modified", "CANARY-reason", True),
    ]


@pytest.mark.parametrize("decisions", [*product(("accept", "modify", "bypass"), repeat=3)])
def test_what_leads_to_the_dispute_is_written_last(decisions: tuple[str, ...]) -> None:
    """The last event of a slot is its last action (spec 04-01 §處理狀況 第 52 條).

    Every mix of three output types in every order: a review with a correction or with something
    that cannot be decided never looks accepted, whichever output type comes last.
    """
    case = copy.deepcopy(BY_NAME["one of three changed is enough for a dispute"])
    others = (
        {"paths": [["neutral"]]},
        {"scores": [{"dimension": "score", "value": 5}]},
        {"spans": [{"label": "LOC", "text": "Ann", "start": 0, "end": 3}]},
    )
    case["sent"] = [
        {**answer, "decision": decision, "reason": ""}
        | ({"value": other} if decision == "modify" else {})
        for answer, decision, other in zip(case["annotator"], decisions, others, strict=True)
    ]
    kinds = [answer["outputType"] for answer in case["annotator"]]

    outcome = _outcome(case)

    decided = list(zip(kinds, decisions, strict=True))
    accepted = [(kind, "accepted") for kind, decision in decided if decision == "accept"]
    disputed = [(kind, TOLD[decision]) for kind, decision in decided if decision != "accept"]
    assert [(event.output_key, event.action) for event in outcome.events] == accepted + disputed
    assert (outcome.events[-1].action == "accepted") is outcome.settled
    # What is stored keeps the order of the settings.
    assert [entry["output_key"] for entry in outcome.payload["outputs"]] == kinds


def _entry(
    key: str, decision: str, reason: str, *, answer: dict[str, Any], changed: bool = False
) -> dict[str, Any]:
    kept = {name: value for name, value in answer.items() if name != "kind"}
    return {
        "output_key": key,
        "decision": decision,
        "reason": reason,
        "answer_changed": changed,
        "answer": {"kind": key, **kept},
    }


@pytest.mark.parametrize(
    "name",
    [
        "one label that cannot be decided, taken away",
        "one label that cannot be decided, changed to one that is no option",
        "one of two scores taken away, cannot be decided",
        "a text that is too long, cannot be decided",
        "one label that cannot be decided, unchanged",
    ],
)
def test_the_annotators_answer_is_kept_when_the_other_cannot_stand(name: str) -> None:
    """Scenario: 無法裁決不檢查答案."""
    case = BY_NAME[name]

    [entry] = _outcome(case).payload["outputs"]

    assert entry["answer"] == _stored(case["annotator"][0])
    assert (entry["decision"], entry["answer_changed"]) == ("bypass", False)


def test_an_answer_that_can_stand_is_kept_when_it_cannot_be_decided() -> None:
    case = BY_NAME["one label that cannot be decided, changed"]

    [event] = (outcome := _outcome(case)).events

    assert outcome.snapshot == {"outputs": [_stored(case["sent"][0])]}
    assert (event.action, event.answer_changed) == ("bypassed", True)


def test_an_answer_without_a_difference_is_kept_as_the_annotator_wrote_it() -> None:
    """Another order or another reason of a bypass is no change, so nothing new is stored."""
    for name in (
        "two labels in another order are the same",
        "unable to determine accepted with another reason is no change",
    ):
        case = BY_NAME[name]
        assert _outcome(case).snapshot == {"outputs": [_stored(case["annotator"][0])]}


def test_the_same_answer_is_not_checked_again() -> None:
    """What was submitted under other rules can still be accepted."""
    case = copy.deepcopy(BY_NAME["a text accepted as it is"])
    for answer in (case["annotator"][0], case["sent"][0]):
        answer["value"] = {"text": "longer than ten characters"}

    assert _outcome(case).settled


def test_an_answer_of_no_shape_is_a_problem_and_no_fault() -> None:
    case = copy.deepcopy(BY_NAME["one label modified"])
    for value in ("CANARY", 1, [], {"paths": "CANARY"}, {"spans": []}):
        case["sent"][0]["value"] = value

        assert [each.code for each in _outcome(case).problems] == ["invalid_shape"]


def test_an_output_type_nobody_ships_is_judged_by_what_it_registers() -> None:
    """Scenario: 虛構的輸出類型走得到定稿, the rules' part."""
    catalog, task = _invented()
    known = BY_NAME["entities and relations both accepted"]
    names = dict(zip(SHARED["tasks"][known["task"]]["outputs"], task["outputs"], strict=True))

    def renamed(answers: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [each | {"outputType": names[each["outputType"]]} for each in answers]

    annotator: list[Output] = [_stored(each) for each in renamed(known["annotator"])]
    item: AnsweredItem = _item(SHARED["items"][known["item"]])
    rules = _rules(task, catalog)
    accepted = [_sent(each) for each in renamed(known["sent"])]
    entities = accepted[0].answer
    fewer = SentOutput(entities.output_type, {"spans": entities.value["spans"][:1]}, False, "")

    settled = review_outcome(accepted, annotator, rules, item)
    disputed = review_outcome(
        [SentDecision("modify", "", fewer), accepted[1]], annotator, rules, item
    )

    assert (settled.settled, settled.dispute_count) == (True, 0)
    assert (disputed.settled, disputed.dispute_count) == (False, 1)
