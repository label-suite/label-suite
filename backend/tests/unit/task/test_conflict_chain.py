"""Who decided what about every item that was in dispute (spec review-result "曾經爭議的項目各有
一條責任鏈"; annotation-review-submission D6).
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.modules.task.answer_formats import AnswerFormat
from app.modules.task.conflict_chain import Conflict, conflict_chain
from app.modules.task.history_types import HistoryActor, HistoryContentRow
from app.modules.task.work_states import HistoryAction

FORMS = {
    "one": AnswerFormat("labels", max_paths=1),
    "many": AnswerFormat("labels"),
    "scores": AnswerFormat("scores"),
    "spans": AnswerFormat("spans"),
    "links": AnswerFormat("relations"),
    "words": AnswerFormat("text"),
}
SLOT, AT = uuid.UUID(int=1), datetime(2026, 12, 23, 3, 0, tzinfo=UTC)

type Answers = dict[str, Any]
type Decided = dict[str, tuple[HistoryAction, Any]]
"""By output type what was done, and the changed answer or ``None``."""


def _payload(values: Answers) -> dict[str, Any]:
    return {
        "outputs": [
            value
            if isinstance(value, dict) and "bypassed" in value
            else {"kind": kind, "value": value, "bypassed": False, "bypass_reason": ""}
            for kind, value in values.items()
        ]
    }


def _bypassed(kind: str) -> dict[str, Any]:
    return {"kind": kind, "value": None, "bypassed": True, "bypass_reason": "CANARY-why"}


def _row(minute: int, who: str, action: HistoryAction, **more: Any) -> HistoryContentRow:
    values: dict[str, Any] = {
        "id": uuid.uuid4(),
        "assignment_id": SLOT,
        "actor": HistoryActor("annotator" if who == "Ann" else "reviewer", who, None),
        "action": action,
        "occurred_at": AT + timedelta(minutes=minute),
        "output_key": None,
        "reason": "CANARY-reason",
        "snapshot": None,
        "source_id": uuid.UUID(int=100 + minute),
        "actor_no": 1,
    }
    return HistoryContentRow(**(values | more))


def _events(answers: Answers, *reviews: Decided) -> list[HistoryContentRow]:
    """Return a submission and these reviews, all by one reviewer, the oldest first."""
    rows = [_row(0, "Ann", "submitted", snapshot=_payload(answers))]
    for minute, decided in enumerate(reviews, start=1):
        changed = answers | {key: value for key, (_, value) in decided.items() if value is not None}
        rows += [
            _row(
                minute,
                "Rae",
                action,
                output_key=key,
                snapshot=None if value is None else _payload(changed),
            )
            for key, (action, value) in decided.items()
        ]
    return rows


def _chain(events: list[HistoryContentRow], *, own: bool = True) -> tuple[Conflict, ...]:
    return conflict_chain(events, FORMS.__getitem__, own=own)


def _span(text: str, start: int = 0, label: str = "ORG") -> dict[str, Any]:
    return {"label": label, "text": text, "start": start, "end": start + len(text)}


def _link(kind: str) -> dict[str, Any]:
    ends = {name: {"text": name} for name in ("subject", "relation", "object")}
    return {**ends, "type": kind}


ACCEPTED: tuple[HistoryAction, None] = ("accepted", None)

SHAPES: dict[str, tuple[Any, Any, Any]] = {
    "one": (
        {"paths": [["positive"]]},
        {"paths": [["negative"]]},
        [{"paths": [["positive"]]}],
    ),
    "many": (
        {"paths": [["a"], ["b"]]},
        {"paths": [["a"], ["c"]]},
        [{"paths": [["b"]]}, {"paths": [["c"]]}],
    ),
    "scores": (
        {"scores": [{"dimension": "x", "value": 1}, {"dimension": "y", "value": 2}]},
        {"scores": [{"dimension": "x", "value": 1}, {"dimension": "y", "value": 3}]},
        [{"scores": [{"dimension": "y", "value": 2}]}],
    ),
    "spans": (
        {"spans": [_span("Ann"), _span("Bob", 4)]},
        {"spans": [_span("Ann")]},
        [{"spans": [_span("Bob", 4)]}],
    ),
    "links": (
        {"triples": [_link("met")]},
        {"triples": [_link("met"), _link("knows")]},
        [{"triples": [_link("knows")]}],
    ),
    "words": ({"text": "one"}, {"text": "two"}, [{"text": "one"}]),
}
"""By shape: the annotator's answer, the reviewer's, and the item of each row."""


@pytest.mark.parametrize("kind", SHAPES)
def test_every_shape_has_a_row_for_each_item_in_dispute(kind: str) -> None:
    before, after, items = SHAPES[kind]

    chain = _chain(_events({kind: before}, {kind: ("modified", after)}, {kind: ACCEPTED}))

    assert [(each.output_type, each.item) for each in chain] == [(kind, item) for item in items]
    for each in chain:
        assert [(step.role, step.name, step.decision, step.at) for step in each.steps] == [
            ("annotator", "Ann", None, AT),
            ("reviewer", "Rae", "modify", AT + timedelta(minutes=1)),
            ("reviewer", "Rae", "accept", AT + timedelta(minutes=2)),
        ]
    assert "CANARY" not in repr(chain)


def test_what_was_never_in_dispute_has_no_row() -> None:
    """Also when another output type was, and when nothing was at all."""
    answers = {"one": {"paths": [["positive"]]}, "words": {"text": "one"}}
    changed: Decided = {"one": ACCEPTED, "words": ("modified", {"text": "two"})}

    assert _chain(_events(answers, {"one": ACCEPTED, "words": ACCEPTED})) == ()
    [only] = _chain(_events(answers, changed, {"one": ACCEPTED, "words": ACCEPTED}))
    assert only.output_type == "words"


def test_an_accepted_answer_that_was_changed_is_in_dispute_too() -> None:
    changed: Decided = {"one": ("accepted", {"paths": [["negative"]]})}

    [only] = _chain(_events({"one": {"paths": [["positive"]]}}, changed, {"one": ACCEPTED}))

    assert [step.decision for step in only.steps] == [None, "accept", "accept"]


@pytest.mark.parametrize("changed", [None, {"paths": [["a"], ["c"]]}], ids=["same", "changed"])
def test_what_could_not_be_decided_is_one_row_without_an_item(changed: Any) -> None:
    decided: Decided = {"many": ("bypassed", changed)}

    [only] = _chain(_events({"many": {"paths": [["a"], ["b"]]}}, decided, {"many": ACCEPTED}))

    assert only.item is None
    assert [step.decision for step in only.steps] == [None, "bypass", "accept"]


def test_unable_to_determine_on_one_side_is_the_whole_output_type() -> None:
    answers = {"many": {"paths": [["a"]]}}

    [taken] = _chain(_events(answers, {"many": ("modified", _bypassed("many"))}))
    [given] = _chain(
        _events({"many": _bypassed("many")}, {"many": ("modified", {"paths": [["a"]]})})
    )

    assert (taken.item, given.item) == (None, None)


def test_an_answer_with_one_value_has_one_row_however_it_was_disputed() -> None:
    reviews: list[Decided] = [
        {"one": ("bypassed", None)},
        {"one": ("modified", {"paths": [["negative"]]})},
        {"one": ACCEPTED},
    ]

    [only] = _chain(_events({"one": {"paths": [["positive"]]}}, *reviews))

    assert only.item == {"paths": [["positive"]]}
    assert [step.decision for step in only.steps] == [None, "bypass", "modify", "accept"]


def test_every_review_adds_its_items_and_all_have_every_step() -> None:
    """The order is that of the first review an item was in dispute in, then of the differences."""
    reviews: list[Decided] = [
        {"many": ("modified", {"paths": [["a"], ["c"]]})},
        {"many": ("modified", {"paths": [["b"], ["d"]]})},
        {"many": ACCEPTED},
    ]

    chain = _chain(_events({"many": {"paths": [["a"], ["b"]]}}, *reviews))

    assert [each.item for each in chain] == [{"paths": [[name]]} for name in ("b", "c", "a", "d")]
    assert {tuple(step.decision for step in each.steps) for each in chain} == {
        (None, "modify", "modify", "accept")
    }


def test_what_only_somebody_else_added_is_not_said() -> None:
    """An item the annotator has is in the result anyway; one a reviewer added is only his."""
    answers = {"spans": {"spans": [_span("Ann")]}}
    added: Decided = {"spans": ("modified", {"spans": [_span("CANARY-added", 9)]})}
    events = _events(answers, added, {"spans": ACCEPTED})

    mine, others = _chain(events), _chain(events, own=False)

    assert [each.item for each in mine] == [
        {"spans": [_span("Ann")]},
        {"spans": [_span("CANARY-added", 9)]},
    ]
    assert [each.item for each in others] == [{"spans": [_span("Ann")]}, None]
    assert [each.steps for each in others] == [each.steps for each in mine]


def test_the_answer_that_was_reviewed_counts_and_not_one_before_it() -> None:
    first = _row(0, "Ann", "submitted", snapshot=_payload({"words": {"text": "CANARY-first"}}))
    later = _events({"words": {"text": "one"}}, {"words": ("modified", {"text": "two"})})

    [only] = _chain([first, *later])

    assert only.item == {"text": "one"}


def test_a_deleted_account_is_told_by_its_code() -> None:
    events = _events({"words": {"text": "one"}}, {"words": ("bypassed", None)})
    gone = HistoryActor("reviewer", None, "ABC234")
    events = [events[0], _row(1, "Rae", "bypassed", output_key="words", actor=gone)]

    [only] = _chain(events)

    assert (only.steps[1].name, only.steps[1].deleted_code) == (None, "ABC234")


def test_without_a_submission_there_is_nothing_to_tell() -> None:
    assert _chain([]) == ()
    assert _chain(_events({"words": {"text": "one"}}, {"words": ("bypassed", None)})[1:]) == ()
