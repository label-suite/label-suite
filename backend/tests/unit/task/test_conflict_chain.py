"""Who decided what about every item that was in dispute (spec review-result "曾經爭議的項目各有
一條責任鏈"; annotation-review-submission D6).
"""

import uuid
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.modules.task.answer_formats import AnswerFormat
from app.modules.task.conflict_chain import Conflict, VotedItem, conflict_chain
from app.modules.task.history_types import HistoryActor, HistoryContentRow
from app.modules.task.work_states import ArbitrationChoice, ExceptionAction, HistoryAction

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
type Votes = dict[uuid.UUID, VotedItem]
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


# --- with a ruling ----------------------------------------------------------------------


def _ruled(*taken: tuple[str, str, ArbitrationChoice]) -> tuple[list[HistoryContentRow], Votes]:
    """Return the events of one ruling and its votes: output type, key and choice of each."""
    votes = {
        uuid.UUID(int=900 + n): VotedItem(key, choice) for n, (_, key, choice) in enumerate(taken)
    }
    actor = HistoryActor("arbiter", "Ada", None)
    rows = [
        _row(9, "Ada", "adjudicated", actor=actor, output_key=kind, source_id=vote)
        for vote, (kind, _, _) in zip(votes, taken, strict=True)
    ]
    return rows, votes


BOB, CAT = _span("Bob", 4), _span("Cat", 8)
BOB_KEY, CAT_KEY = ('[[null,null,4,7],"ORG"]', '[[null,null,8,11],"ORG"]')


def _one_for_another(
    bob: ArbitrationChoice, cat: ArbitrationChoice, *, own: bool = True
) -> tuple[Conflict, ...]:
    """Return the chain after the reviewer put "Cat" in the place of "Bob"."""
    answers = {"spans": {"spans": [_span("Ann"), BOB]}}
    events = _events(answers, {"spans": ("modified", {"spans": [_span("Ann"), CAT]})})
    rows, votes = _ruled(("spans", BOB_KEY, bob), ("spans", CAT_KEY, cat))
    return conflict_chain([*events, *rows], FORMS.__getitem__, own=own, votes=votes)


def test_every_item_goes_on_with_its_own_ruling() -> None:
    """Scenario: 責任鏈接上仲裁: one was taken from each side."""
    gone, new = _one_for_another("annotator", "reviewer")

    assert (gone.item, new.item) == ({"spans": [BOB]}, {"spans": [CAT]})
    for item, decision in ((gone, "annotator"), (new, "reviewer")):
        assert [(step.role, step.name, step.decision) for step in item.steps] == [
            ("annotator", "Ann", None),
            ("reviewer", "Rae", "modify"),
            ("arbiter", "Ada", decision),
        ]
    assert "CANARY" not in repr((gone, new))


def test_what_nobody_took_is_told_to_nobody_else() -> None:
    """What the reviewer added is named once it was taken, and to whoever may see it anyway."""
    for cat, told in (("reviewer", {"spans": [CAT]}), ("annotator", None), ("neither", None)):
        gone, new = _one_for_another("reviewer", cat, own=False)
        assert (gone.item, new.item) == ({"spans": [BOB]}, told)
        assert _one_for_another("reviewer", cat)[1].item == {"spans": [CAT]}


def test_an_output_type_that_is_one_item_has_one_ruling() -> None:
    answers = {"one": {"paths": [["positive"]]}, "words": {"text": "one"}}
    events = _events(answers, {"one": ("bypassed", None), "words": ACCEPTED})
    rows, votes = _ruled(("one", "whole", "neither"))

    [only] = conflict_chain([*events, *rows], FORMS.__getitem__, own=False, votes=votes)

    assert (only.output_type, only.item) == ("one", None)
    assert [step.decision for step in only.steps] == [None, "bypass", "neither"]


def test_an_item_that_was_settled_before_the_ruling_has_none() -> None:
    """The first review had "Cat" too; the last one, which was ruled on, only took "Bob" away."""
    answers = {"spans": {"spans": [_span("Ann"), BOB]}}
    events = _events(
        answers,
        {"spans": ("modified", {"spans": [_span("Ann"), BOB, CAT]})},
        {"spans": ("modified", {"spans": [_span("Ann")]})},
    )
    rows, votes = _ruled(("spans", BOB_KEY, "reviewer"))

    chain = conflict_chain([*events, *rows], FORMS.__getitem__, own=True, votes=votes)

    assert [(each.item, len(each.steps)) for each in chain] == [
        ({"spans": [CAT]}, 3),
        ({"spans": [BOB]}, 4),
    ]


def _resolved(
    minute: int, *made: tuple[str, str, ExceptionAction]
) -> tuple[list[HistoryContentRow], Votes]:
    """Return the events of one resolution and what each is about: output type, key and action."""
    about = {uuid.uuid4(): (kind, VotedItem(key, action)) for kind, key, action in made}
    rows = [
        _row(
            minute,
            "Lee",
            "excluded" if item.choice == "exclude" else "exception_resolved",
            output_key=kind,
            source_id=resolution,
        )
        for resolution, (kind, item) in about.items()
    ]
    return rows, {resolution: item for resolution, (_, item) in about.items()}


def test_an_item_goes_on_with_what_the_project_leader_made_of_it() -> None:
    """Scenario: 責任鏈接上例外收尾: an answer of his own comes behind the ruling it replaced, and
    every step has his part and his name."""
    answers = {"spans": {"spans": [_span("Ann"), BOB]}}
    events = _events(answers, {"spans": ("modified", {"spans": [_span("Ann"), CAT]})})
    ruled, votes = _ruled(("spans", BOB_KEY, "annotator"), ("spans", CAT_KEY, "neither"))
    own, about = _resolved(9, ("spans", BOB_KEY, "custom"), ("spans", CAT_KEY, "custom"))

    gone, new = conflict_chain(
        [*events, *ruled, *own], FORMS.__getitem__, own=True, votes=votes | about
    )

    assert [(s.role, s.name, s.decision) for s in gone.steps[2:]] == [
        ("arbiter", "Ada", "annotator"),
        ("project_leader", "Lee", "custom"),
    ]
    assert [s.decision for s in new.steps[2:]] == ["neither", "custom"]
    assert "CANARY" not in repr((gone, new))


@pytest.mark.parametrize(
    ("last", "told"),
    [("reviewer", True), ("annotator", False), ("exclude", False), ("custom", False)],
)
def test_what_nobody_took_in_the_end_is_told_to_nobody_else(
    last: ExceptionAction, told: bool
) -> None:
    """The reviewer's "Cat" was left to the leader; also when he had taken it once and then wrote an
    answer of his own, it is not in the final answer."""
    answers = {"spans": {"spans": [_span("Ann")]}}
    events = _events(answers, {"spans": ("modified", {"spans": [_span("Ann"), CAT]})})
    ruled, votes = _ruled(("spans", CAT_KEY, "neither"))
    first, about = _resolved(8, ("spans", CAT_KEY, "reviewer"))
    after, more = _resolved(9, ("spans", CAT_KEY, last))

    def item(*rows: HistoryContentRow, own: bool) -> Any:
        [only] = conflict_chain(
            [*events, *ruled, *rows], FORMS.__getitem__, own=own, votes=votes | about | more
        )
        return only.item

    for rows in ((*after,), (*first, *after)):
        assert item(*rows, own=False) == ({"spans": [CAT]} if told else None)
        assert item(*rows, own=True) == {"spans": [CAT]}


def test_an_item_that_was_left_out_says_so() -> None:
    answers = {"one": {"paths": [["positive"]]}}
    events = _events(answers, {"one": ("bypassed", None)})
    ruled, votes = _ruled(("one", "whole", "neither"))
    out, about = _resolved(9, ("one", "whole", "exclude"))

    [only] = conflict_chain(
        [*events, *ruled, *out], FORMS.__getitem__, own=False, votes=votes | about
    )

    assert [step.decision for step in only.steps] == [None, "bypass", "neither", "excluded"]


def test_a_ruling_of_the_project_leader_is_no_arbitration_and_no_resolution() -> None:
    """Scenarios: 責任鏈接上負責人裁定; 裁定與例外收尾都是專案負責人時分得開: he took a side of one
    item, and of the other neither and later the same side. Only the first two are rulings."""
    answers = {"spans": {"spans": [_span("Ann"), BOB]}}
    events = _events(answers, {"spans": ("modified", {"spans": [_span("Ann"), CAT]})})
    ruled, votes = _ruled(("spans", BOB_KEY, "reviewer"), ("spans", CAT_KEY, "neither"))
    leader = HistoryActor("project_leader", "Lee", None)
    by_him = [replace(each, actor=leader) for each in ruled]
    later, about = _resolved(9, ("spans", CAT_KEY, "reviewer"))

    gone, new = conflict_chain(
        [*events, *by_him, *later], FORMS.__getitem__, own=True, votes=votes | about
    )

    assert [(s.role, s.decision, s.is_ruling) for s in gone.steps] == [
        ("annotator", None, False),
        ("reviewer", "modify", False),
        ("project_leader", "reviewer", True),
    ]
    assert [(s.role, s.decision, s.is_ruling) for s in new.steps[2:]] == [
        ("project_leader", "neither", True),
        ("project_leader", "reviewer", False),
    ]


def test_a_ruling_of_an_arbiter_is_told_as_one() -> None:
    events = _events({"one": {"paths": [["positive"]]}}, {"one": ("bypassed", None)})
    ruled, votes = _ruled(("one", "whole", "reviewer"))

    [only] = conflict_chain([*events, *ruled], FORMS.__getitem__, own=False, votes=votes)

    assert [(s.role, s.is_ruling) for s in only.steps] == [
        ("annotator", False),
        ("reviewer", False),
        ("arbiter", True),
    ]
