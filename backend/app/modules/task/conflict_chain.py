"""Who decided what about each item that was in dispute.

Spec 04-02 §定稿結果卡, §責任鏈與它誠實的那一句; annotation-review-submission D6.

It is worked out from the annotation history, the only place where who did what is kept, and stored
nowhere. The answers in the history are compared with ``answer_diff.compare``, the rule that said
what was in dispute when the review was sent, so an item is the same one here. Neither a reason nor
what somebody changed an answer to comes out of this file: of an item only the annotator's side is
told, and one that only a reviewer ever had just to whoever reviewed the unit or ruled on it, or to
everybody once it was taken and is in the final answer. Which item a ruling or a
resolution is about is in no event but in its vote, so the caller brings the votes.

A pure function; ``service/sent_review.py`` decides whom the unit belongs to.
"""

import uuid
from collections import defaultdict
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal

from app.modules.task.answer_diff import WHOLE, DiffItem, Output, compare
from app.modules.task.answer_formats import AnswerFormat
from app.modules.task.answer_values import entry_value
from app.modules.task.decision_payload import Decision
from app.modules.task.history_types import HistoryContentRow
from app.modules.task.work_states import ArbitrationChoice, ExceptionAction, HistoryAction

__all__ = ["Conflict", "ConflictStep", "VotedItem", "conflict_chain"]

_DECISIONS: Mapping[HistoryAction, Decision] = {
    "accepted": "accept",
    "modified": "modify",
    "bypassed": "bypass",
}


@dataclass(frozen=True, slots=True)
class VotedItem:
    """What a vote or a resolution says: which item of its output type it is of, and the choice."""

    item_key: str = field(repr=False)
    choice: ArbitrationChoice | ExceptionAction


@dataclass(frozen=True, slots=True)
class ConflictStep:
    """What one person did to an item.

    Attributes:
        role: In which part.
        name: The name; ``None`` once the account is deleted.
        deleted_code: The code of a deleted account.
        at: When.
        decision: What was decided; ``None`` for the annotator.
        is_ruling: Whether it is the ruling on the unit.
    """

    role: Literal["annotator", "reviewer", "arbiter", "project_leader"]
    name: str | None
    deleted_code: str | None
    at: datetime
    decision: Decision | ArbitrationChoice | Literal["custom", "excluded"] | None
    is_ruling: bool = False


@dataclass(frozen=True, slots=True)
class Conflict:
    """One item that was in dispute at some time.

    Attributes:
        output_type: The output type.
        item: The item alone, in the shape of a value; ``None`` when it is the whole output type
            or may not be said.
        steps: The annotator, then every review of the output type, by time, the ruling on the
            item and what the project leader made of it, which can be more than once.
    """

    output_type: str
    item: Mapping[str, Any] | None = field(repr=False)
    steps: tuple[ConflictStep, ...]


_NO_VOTES: Mapping[uuid.UUID, VotedItem] = {}


def _step(event: HistoryContentRow, vote: VotedItem | None = None) -> ConflictStep:
    decision = _DECISIONS.get(event.action)
    if vote is not None:
        # An arbiter rules, or a project leader where none can; what is left only he resolves.
        is_ruling = event.action == "adjudicated"
        return ConflictStep(
            role=event.actor.acting_as if is_ruling else "project_leader",
            name=event.actor.name,
            deleted_code=event.actor.deleted_code,
            at=event.occurred_at,
            decision="excluded" if vote.choice == "exclude" else vote.choice,
            is_ruling=is_ruling,
        )
    return ConflictStep(
        role="annotator" if decision is None else "reviewer",
        name=event.actor.name,
        deleted_code=event.actor.deleted_code,
        at=event.occurred_at,
        decision=decision,
    )


def _output(event: HistoryContentRow, output_type: str) -> Output | None:
    """Return the answer to one output type an event left, ``None`` without a snapshot."""
    outputs = [] if event.snapshot is None else event.snapshot["outputs"]
    return next((each for each in outputs if each["kind"] == output_type), None)


def _told(item: DiffItem, form: AnswerFormat, *, shown: bool) -> Mapping[str, Any] | None:
    """Return an item in the shape of a value, or ``None`` when it is not to be said.

    ``shown`` is whether what only the reviewer had may be told.
    """
    if item.item_key == WHOLE:
        # On one side of a bypass this is the whole output type and no value.
        value = item.before
        return None if value is None or "bypassed" in value else value
    entry = item.before if item.before is not None or not shown else item.after
    return None if entry is None else entry_value(form.presentation, entry)


def _items(
    before: Output,
    reviews: Sequence[HistoryContentRow],
    form: AnswerFormat,
    *,
    own: bool,
    taken: Collection[str],
) -> dict[str, Mapping[str, Any] | None]:
    """Return every item that was in dispute, by its key, in the order they came up."""
    found: dict[str, Mapping[str, Any] | None] = {}
    for review in reviews:
        if review.action == "bypassed":
            found.setdefault(WHOLE, None)
            continue
        after = _output(review, before["kind"])
        for item in () if after is None else compare(before, after, form).items:
            if found.get(item.item_key) is None:
                found[item.item_key] = _told(item, form, shown=own or item.item_key in taken)
    return found


def conflict_chain(
    events: Sequence[HistoryContentRow],
    forms: Callable[[str], AnswerFormat],
    *,
    own: bool,
    votes: Mapping[uuid.UUID, VotedItem] = _NO_VOTES,
) -> tuple[Conflict, ...]:
    """Return a row for each item of a unit that was in dispute at some time.

    Comparing large answers takes a while, so it is not to be called on the event loop.

    Args:
        events: The submissions and reviews of one slot with their content, the oldest first.
        forms: The registered shape of an output type.
        own: Whether the viewer himself reviewed the unit or ruled on it.
        votes: The votes on the unit and its resolutions by their identifier, which its events
            name; none without a ruling.

    Returns:
        The rows in the order of the output types, then of the differences. None without a
        submission or a dispute.
    """
    submitted = [event for event in events if event.action == "submitted"]
    if not submitted:
        return ()
    # Once a review was sent the answer cannot change, so the last one is what was reviewed.
    base = submitted[-1]
    chain: list[Conflict] = []
    for before in () if base.snapshot is None else base.snapshot["outputs"]:
        kind = before["kind"]
        reviews = [
            event for event in events if event.output_key == kind and event.action in _DECISIONS
        ]
        ruled: defaultdict[str, list[ConflictStep]] = defaultdict(list)
        for event in events:
            vote = None if event.source_id is None else votes.get(event.source_id)
            if event.output_key == kind and vote is not None:
                ruled[vote.item_key].append(_step(event, vote))
        # What was decided last holds: what an answer of the leader's own replaced was not taken.
        taken = {key for key, decided in ruled.items() if decided[-1].decision == "reviewer"}
        items = _items(before, reviews, forms(kind), own=own, taken=taken)
        steps = tuple(_step(event) for event in (base, *reviews)) if items else ()
        chain += [
            Conflict(kind, item, (*steps, *ruled.get(key, ()))) for key, item in items.items()
        ]
    return tuple(chain)
