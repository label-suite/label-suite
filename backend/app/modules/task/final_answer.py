"""What a ruling makes of the two answers, and which choices do not fit together.

Spec 04-02 §仲裁版面 clauses 4, 19 and 22; annotation-arbitration D5. This is the only place that
says it. The browser tells the same before anything is sent, from what the platform gives it;
``tests/contracts/final_answer_cases.json`` holds both to the same result.

- Every output type begins with the annotator's answer. The annotator's side of an item changes
  nothing, the reviewer's side takes its place, and what is not there is taken away.
- Relations come last: one leaves when an entity it uses is not there any more, whoever it is from
  and whether anybody disputed it. An entity is still there when any has its place. While an
  item is open, both of its places count as there.
- When the entities are "unable to determine" the relations are too, for the same reason.

Pure functions that look at registered shapes and settings and never at the name of an output type
(Hard Rule 5).
"""

from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

from app.modules.task.answer_check import overlaps, placed
from app.modules.task.answer_diff import Output, entry_key, is_one_value
from app.modules.task.answer_settings import AnswerRules, OutputRules
from app.modules.task.answer_values import answer_entries, value_of
from app.modules.task.dispute_items import (
    DisputeItem,
    Disputes,
    DisputeSide,
    End,
    entity_source,
    positions,
)
from app.modules.task.work_states import ArbitrationChoice

__all__ = [
    "FinalAnswer",
    "ItemChoice",
    "LeftOut",
    "Misfit",
    "MisfitCode",
    "final_answer",
    "misfits",
    "ruled_answer",
]

type ItemChoice = ArbitrationChoice | None
"""Whose side of an item was taken; ``None`` while nobody has decided."""

type MisfitCode = Literal["overlap", "too_many"]
"""Two ranges share characters although they must not, or there are more labels than allowed."""


@dataclass(frozen=True, slots=True)
class Misfit:
    """An item whose choice does not fit together with another.

    Attributes:
        item: Which item, from 0, in the order of ``Disputes.items``.
        code: What is wrong.
    """

    item: int
    code: MisfitCode


@dataclass(frozen=True, slots=True)
class LeftOut:
    """A relation that left with an entity it uses."""

    output_type: str
    relation: Mapping[str, Any] = field(repr=False)


@dataclass(frozen=True, slots=True)
class FinalAnswer:
    """What the choices end with.

    Attributes:
        outputs: The answer to every output type as it is stored, in the settings' order; ``None``
            while an item is open.
        left_out: The relations that leave with an entity, in the order of the answer.
        undecidable_with: The output types that become "unable to determine" and the one whose
            entities they use.
        basis: Whose side was taken anywhere, each once.
    """

    outputs: tuple[Output, ...] | None = field(repr=False)
    left_out: tuple[LeftOut, ...]
    undecidable_with: tuple[tuple[str, str], ...]
    basis: tuple[str, ...]

    @property
    def payload(self) -> dict[str, Any]:
        """What is stored of it (``annotation_final_answer.payload``).

        Raises:
            ValueError: An item is open, so there is no final answer.
        """
        if self.outputs is None:
            raise ValueError("a unit with an open item has no final answer")
        return {
            "outputs": [dict(each) for each in self.outputs],
            "left_out": [
                {"output_key": each.output_type, "relation": dict(each.relation)}
                for each in self.left_out
            ],
            "undecidable_with": [
                {"output_key": kind, "source": source} for kind, source in self.undecidable_with
            ],
            "basis": list(self.basis),
        }


@dataclass(frozen=True, slots=True)
class _Entry:
    """An entry of the answer.

    Attributes:
        value: The entry.
        ends: Of a relation, the ends that use an entity.
        item: The item it is of; ``None`` when nobody disputes it.
        is_open: Whether that item is open.
    """

    value: Any
    ends: tuple[End, ...] = ()
    item: int | None = None
    is_open: bool = False


@dataclass(frozen=True, slots=True)
class _Taken:
    """What was taken for one output type, before it follows another.

    Attributes:
        output: The answer as it is so far; an open item counts as the annotator's.
        entries: Its entries; none when it is "unable to determine" or has one value.
        open_places: The entries of both sides of every open item.
        is_open: Whether an item is open.
        is_unknown: Whether that is the whole output type.
    """

    output: Output
    entries: tuple[_Entry, ...] = ()
    open_places: tuple[Any, ...] = ()
    is_open: bool = False
    is_unknown: bool = False


def _output(kind: str, side: DisputeSide) -> dict[str, Any]:
    """Return a whole side as an answer; what could not be decided is "unable to determine"."""
    undecidable = side.kind == "undecidable"
    return {
        "kind": kind,
        "value": None if undecidable else side.value,
        "bypassed": undecidable,
        "bypass_reason": side.bypass_reason,
    }


def _ends(side: DisputeSide) -> dict[int, tuple[End, ...]]:
    return {use.index: use.ends for use in side.uses}


type _Chosen = Sequence[tuple[int, DisputeItem, ItemChoice]]
"""The items of one output type, each with its number and what was chosen."""


def _side(item: DisputeItem, choice: ItemChoice) -> DisputeSide | None:
    if choice == "annotator":
        return item.annotator
    return item.reviewer if choice == "reviewer" else None


def _whole(form: OutputRules, submitted: Output, chosen: _Chosen) -> _Taken:
    """Return what was taken for an output type that is one item."""
    [(number, item, choice)] = chosen
    side = _side(item, choice)
    if side is None:
        return _Taken(submitted, is_open=True, is_unknown=True)
    output = _output(item.output_type, side)
    if side.value is None or is_one_value(form.answer):
        return _Taken(output)
    ends = _ends(side)
    entries = answer_entries(form.answer.presentation, side.value)
    return _Taken(
        output,
        tuple(_Entry(each, ends.get(at, ()), number) for at, each in enumerate(entries)),
    )


def _entry(shape: OutputRules, number: int, side: DisputeSide, *, is_open: bool) -> _Entry | None:
    """Return the entry one side has for an item, ``None`` when it has none."""
    if side.value is None:
        return None
    [value] = answer_entries(shape.answer.presentation, side.value)
    return _Entry(value, _ends(side).get(0, ()), number, is_open)


def _entries(
    rules: OutputRules, submitted: Output, agreed: Mapping[int, tuple[End, ...]], chosen: _Chosen
) -> _Taken:
    """Return what was taken entry by entry, in the annotator's order and then the reviewer's."""
    form = rules.answer
    if submitted["bypassed"] or is_one_value(form):
        return _Taken(submitted)
    left = {
        entry_key(form, each): _Entry(each, agreed.get(at, ()))
        for at, each in enumerate(answer_entries(form.presentation, submitted["value"]))
    }
    open_places: list[Any] = []
    for number, item, choice in chosen:
        is_open = _side(item, choice) is None
        both = (item.annotator, item.reviewer)
        sides = [_entry(rules, number, side, is_open=is_open) for side in both]
        # Until somebody decides the answer is what it was.
        taken = sides[1] if choice == "reviewer" else sides[0]
        if taken is None:
            left.pop(item.item_key, None)
        else:
            left[item.item_key] = taken
        if is_open:
            open_places += [each.value for each in sides if each is not None]
    entries = tuple(left.values())
    value = value_of(form.presentation, [each.value for each in entries])
    # What nobody changed is given back as it was submitted.
    output = submitted if not chosen else {**submitted, "value": value}
    return _Taken(output, entries, tuple(open_places), is_open=bool(open_places))


def _taken(
    annotator: Sequence[Output],
    disputes: Disputes,
    choices: Sequence[ItemChoice],
    rules: AnswerRules,
) -> dict[str, _Taken]:
    """Return what was taken for each output type of the task."""
    submitted = {each["kind"]: each for each in annotator}
    by_output: defaultdict[str, list[tuple[int, DisputeItem, ItemChoice]]] = defaultdict(list)
    for number, (item, choice) in enumerate(zip(disputes.items, choices, strict=True)):
        by_output[item.output_type].append((number, item, choice))
    found = {}
    for key, own in rules.outputs.items():
        chosen = by_output[key]
        if any(item.is_whole for _, item, _ in chosen):
            found[key] = _whole(own, submitted[key], chosen)
        else:
            uses = {use.index: use.ends for use in disputes.agreed_relations.get(key, ())}
            found[key] = _entries(own, submitted[key], uses, chosen)
    return found


def _overlapping(entries: Sequence[_Entry]) -> set[int]:
    """Return the item of every entry that shares characters with another.

    What nobody disputes is in both answers and overlaps with nothing in either.
    """
    spans = [
        at for index, each in enumerate(entries) if (at := placed(index, each.value)) is not None
    ]
    found = {entries[index].item for pair in overlaps(spans) for index in pair}
    return {item for item in found if item is not None}


def misfits(
    annotator: Sequence[Output],
    disputes: Disputes,
    choices: Sequence[ItemChoice],
    rules: AnswerRules,
) -> tuple[Misfit, ...]:
    """Return the items whose choices do not fit together, by item.

    Only two things are looked at: whether ranges overlap although they must not, and whether there
    are more labels than the task allows. An open item is left out of it, and an output type that is
    one item always fits. The largest answer takes a while, so it is not to be called on the event
    loop.

    Args:
        annotator: The submitted answer, every output type of the task.
        disputes: What is in dispute.
        choices: What was chosen for each of its items.
        rules: What the settings ask of an answer.
    """
    found: list[Misfit] = []
    for key, taken in _taken(annotator, disputes, choices, rules).items():
        own = rules.outputs[key]
        entries = [each for each in taken.entries if not each.is_open]
        chosen = {each.item for each in entries if each.item is not None}
        if not chosen or any(item.is_whole for item in disputes.items if item.output_type == key):
            continue
        if own.answer.presentation == "spans" and not own.may_overlap:
            found += [Misfit(item, "overlap") for item in sorted(_overlapping(entries))]
        if 0 < own.most_entries < len(entries):
            found += [Misfit(item, "too_many") for item in sorted(chosen)]
    return tuple(sorted(found, key=lambda each: each.item))


@dataclass(frozen=True, slots=True)
class _Followed:
    """An output type after it followed the one its entities come from."""

    output: Output
    left_out: tuple[LeftOut, ...] = ()
    source: str | None = None


def _follow(key: str, taken: Mapping[str, _Taken], rules: AnswerRules) -> _Followed:
    own, source = taken[key], entity_source(key, rules)
    if source is None:
        return _Followed(own.output)
    entities = taken[source]
    if entities.is_unknown:
        return _Followed(own.output)
    if entities.output["bypassed"]:
        output = {**entities.output, "kind": key}
        was_decidable = own.is_unknown or not own.output["bypassed"]
        return _Followed(output, source=source if was_decidable else None)
    if own.is_unknown:
        return _Followed(own.output)
    there = positions((*(each.value for each in entities.entries), *entities.open_places))
    gone = [
        each
        for each in own.entries
        if not each.is_open and not positions(each.value[end] for end in each.ends) <= there
    ]
    if not gone:
        return _Followed(own.output)
    left = {id(each) for each in gone}
    kept = [each.value for each in own.entries if id(each) not in left]
    value = value_of(rules.outputs[key].answer.presentation, kept)
    return _Followed(
        {**own.output, "value": value}, tuple(LeftOut(key, each.value) for each in gone)
    )


def final_answer(
    annotator: Sequence[Output],
    disputes: Disputes,
    choices: Sequence[ItemChoice],
    rules: AnswerRules,
) -> FinalAnswer:
    """Return what the choices end with, and what leaves because of them.

    What leaves is told for whatever is chosen so far. The choices have to fit together
    (``misfits``). The largest answer takes a while, so it is not to be called on the event loop.

    Args:
        annotator: The submitted answer, every output type of the task.
        disputes: What is in dispute.
        choices: What was chosen for each of its items.
        rules: What the settings ask of an answer.
    """
    taken = _taken(annotator, disputes, choices, rules)
    followed = {key: _follow(key, taken, rules) for key in rules.outputs}
    is_open = any(each.is_open for each in taken.values())
    return FinalAnswer(
        outputs=None if is_open else tuple(each.output for each in followed.values()),
        left_out=tuple(left for each in followed.values() for left in each.left_out),
        undecidable_with=tuple(
            (key, each.source) for key, each in followed.items() if each.source is not None
        ),
        basis=tuple(f"arbitration_{side}" for side in ("annotator", "reviewer") if side in choices),
    )


def ruled_answer(
    annotator: Sequence[Output],
    disputes: Disputes,
    choices: Sequence[ItemChoice],
    rules: AnswerRules,
) -> tuple[Output, ...]:
    """Return the whole answer a ruling leaves that does not settle the unit.

    An open item counts as the annotator's, because nobody has changed it, and nothing leaves with
    an entity before the unit is settled.

    Args:
        annotator: The submitted answer, every output type of the task.
        disputes: What is in dispute.
        choices: What was chosen for each of its items.
        rules: What the settings ask of an answer.
    """
    return tuple(each.output for each in _taken(annotator, disputes, choices, rules).values())
