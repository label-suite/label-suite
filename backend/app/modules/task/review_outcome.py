"""What becomes of a review: what keeps it from being sent, or the state it leaves.

Spec 04-02 §審核員送出被擋時, §審核單位怎麼定址; annotation-review-submission D2.

Everything comes from one look at the review, so that what is refused, what is stored and the
state cannot disagree. Whether an answer was changed is told by ``answer_diff.compare`` and never
by the browser, and whether a changed one fits the task by ``answer_check.check_answer``. The
browser tells what will happen by the same rules; ``tests/contracts/review_outcome_cases.json``
holds both to the same result. An output type is known by its registered shape alone (Hard Rule 5).

- An answer that is the annotator's own is not checked again.
- What was sent as an answer is empty when the annotator could not have submitted it for that
  reason. Unlike his, "unable to determine" needs no reason.
- When an output type cannot be decided its answer is not looked at. It is kept when it can stand;
  otherwise the annotator's is, because nobody will ever use it.

Pure functions. A problem holds a place and a code and nothing that anybody wrote.
"""

from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal, cast

from app.modules.task.answer_check import (
    AnsweredItem,
    AnswerErrorCode,
    SentOutput,
    check_answer,
)
from app.modules.task.answer_diff import Output, compare
from app.modules.task.answer_settings import AnswerRules
from app.modules.task.decision_payload import Decision

__all__ = [
    "ReviewEvent",
    "ReviewOutcome",
    "ReviewProblem",
    "ReviewProblemCode",
    "SentDecision",
    "review_outcome",
]

type ReviewProblemCode = (
    Literal["decision_required", "answer_required", "answer_unchanged"] | AnswerErrorCode
)
"""What can be wrong: nothing was decided, there is no answer, a correction corrects nothing, or
the changed answer does not fit the task."""

type _ReviewAction = Literal["accepted", "modified", "bypassed"]
_ACTIONS: Mapping[Decision, _ReviewAction] = {
    "accept": "accepted",
    "modify": "modified",
    "bypass": "bypassed",
}

_ALL = "outputs"
"""The place of what is wrong with the answer as a whole."""


@dataclass(frozen=True, slots=True)
class SentDecision:
    """The decision on one output type and the answer that was on the screen with it."""

    decision: Decision | None
    reason: str = field(repr=False)
    answer: SentOutput


@dataclass(frozen=True, slots=True)
class ReviewProblem:
    """One thing that keeps a review from being sent.

    Attributes:
        field: Where, in the key names of the request and counting from 0.
        code: What is wrong.
    """

    field: str
    code: ReviewProblemCode


@dataclass(frozen=True, slots=True)
class ReviewEvent:
    """What a review did to one output type, for the annotation history."""

    output_key: str
    action: _ReviewAction
    reason: str = field(repr=False)
    answer_changed: bool


@dataclass(frozen=True, slots=True)
class ReviewOutcome:
    """What becomes of a review.

    Attributes:
        problems: Everything that keeps it from being sent, in the order of the request. When
            there is any, the rest is empty.
        payload: What is stored (``annotation_review_submission_revision.decision_payload``): the
            decision, the reason and the whole answer of every output type, in the settings' order.
        settled: Whether everything was accepted without a change.
        dispute_count: How many items are in dispute; 0 exactly when it is settled.
        events: One per output type, as they are to be written: what was accepted first, then what
            was corrected or cannot be decided, each in the settings' order. They have the same
            time, and the last one written is the last action of the unit wherever that is shown,
            so a unit in dispute does not look accepted.
    """

    problems: tuple[ReviewProblem, ...] = ()
    payload: dict[str, Any] = field(default_factory=dict, repr=False)
    settled: bool = False
    dispute_count: int = 0
    events: tuple[ReviewEvent, ...] = ()

    @property
    def snapshot(self) -> dict[str, Any]:
        """The whole answer the review leaves, in the form an annotator's is stored in."""
        return {"outputs": [each["answer"] for each in self.payload["outputs"]]}


@dataclass(frozen=True, slots=True)
class _Judged:
    """One output type: the answer to keep, what it changes and what is wrong with it."""

    answer: Output
    differences: int
    codes: tuple[tuple[str, ReviewProblemCode], ...] = ()


def _broken(
    sent: SentDecision, before: Output, faults: Sequence[tuple[str, AnswerErrorCode]]
) -> _Judged:
    """Judge an answer that cannot stand as it was sent."""
    if sent.decision == "bypass":
        return _Judged(before, 0)
    others = [(at, code) for at, code in faults if code != "required"]
    empty: list[tuple[str, ReviewProblemCode]] = (
        [("", "answer_required")] if len(others) < len(faults) else []
    )
    return _Judged(before, 0, (*empty, *others))


def _judge(
    sent: SentDecision,
    before: Output,
    after: Output,
    faults: Sequence[tuple[str, AnswerErrorCode]],
    rules: AnswerRules,
) -> _Judged:
    """Compare one answer with the annotator's, and check it only when it is another one."""
    if sent.decision is None:
        return _Judged(before, 0, (("", "decision_required"),))
    if after != before:
        if faults:
            return _broken(sent, before, faults)
        differences = len(compare(before, after, rules.outputs[before["kind"]].answer).items)
        if differences:
            return _Judged(after, differences)
    if sent.decision == "modify":
        return _Judged(before, 0, (("", "answer_unchanged"),))
    return _Judged(before, 0)


def review_outcome(
    sent: Sequence[SentDecision],
    annotator: Sequence[Output],
    rules: AnswerRules,
    item: AnsweredItem,
) -> ReviewOutcome:
    """Return what becomes of a review.

    The largest answer takes a while, so it is not to be called on the event loop.

    Args:
        sent: The review as it was sent, in any order; the caller has made sure that every output
            type of the task is there once.
        annotator: The submitted answer under review, every output type of the task.
        rules: What the settings ask of an answer.
        item: The item it answers.

    Raises:
        KeyError: An output type of the task is missing on one side; a fault of the caller, or
            corrupt data.
    """
    places = {each.answer.output_type: place for place, each in enumerate(sent)}
    decided = [sent[places[key]] for key in rules.outputs]
    under_review = {each["kind"]: each for each in annotator}
    checked = check_answer([each.answer for each in decided], rules, item, draft=False)
    faults: defaultdict[str, list[tuple[str, AnswerErrorCode]]] = defaultdict(list)
    for error in checked.errors:
        # A reviewer may leave out why nothing can be determined.
        if error.code != "bypass_reason_required":
            _, _, rest = error.field.partition(".")
            number, _, within = rest.partition(".")
            faults[number].append((within, error.code))
    if not decided:
        return ReviewOutcome(tuple(ReviewProblem(_ALL, code) for _, code in faults[""]))
    judged = [
        _judge(one, under_review[key], after, faults[str(number)], rules)
        for number, (key, one, after) in enumerate(
            zip(rules.outputs, decided, checked.payload["outputs"], strict=True)
        )
    ]
    problems = [
        (places[key], ReviewProblem(f"{_ALL}.{places[key]}{'.' if at else ''}{at}", code))
        for key, each in zip(rules.outputs, judged, strict=True)
        for at, code in each.codes
    ]
    whole = [ReviewProblem(_ALL, code) for _, code in faults[""]]
    if any(each.differences for each in judged) and whole:
        return ReviewOutcome(tuple(whole))
    if problems:
        ordered = sorted(problems, key=lambda pair: pair[0])
        return ReviewOutcome(tuple(problem for _, problem in ordered))
    return _result(rules, decided, judged)


def _result(
    rules: AnswerRules, decided: Sequence[SentDecision], judged: Sequence[_Judged]
) -> ReviewOutcome:
    """Return the outcome of a review that can be sent."""
    outputs: list[dict[str, Any]] = []
    events: list[ReviewEvent] = []
    disputed = 0
    for key, one, each in zip(rules.outputs, decided, judged, strict=True):
        decision = cast(Decision, one.decision)
        reason = "" if decision == "accept" else one.reason
        changed = each.differences > 0
        # What cannot be decided is one item, however much of it was changed.
        disputed += 1 if decision == "bypass" else each.differences
        outputs.append(
            {
                "output_key": key,
                "decision": decision,
                "reason": reason,
                "answer_changed": changed,
                "answer": dict(each.answer),
            }
        )
        events.append(ReviewEvent(key, _ACTIONS[decision], reason, changed))
    return ReviewOutcome(
        payload={"outputs": outputs},
        settled=disputed == 0,
        dispute_count=disputed,
        events=tuple(sorted(events, key=lambda event: event.action != "accepted")),
    )
