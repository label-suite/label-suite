"""What was taken for each output type of a unit, before relations follow their entities.

The first half of ``final_answer``, which says the rules. Every output type begins with the
annotator's answer, and each item changes it by what was chosen. What the project leader made of an
item is known here by two more choices: ``exclude`` leaves an item with nothing on either side, and
with ``custom`` the whole output type is the answer he wrote, whatever its items were before.

Pure functions that look at registered shapes and never at the name of an output type (Hard Rule 5).
"""

from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from app.modules.task.answer_diff import Output, entry_key, is_one_value
from app.modules.task.answer_settings import AnswerRules, OutputRules
from app.modules.task.answer_values import answer_entries, value_of
from app.modules.task.dispute_items import DisputeItem, Disputes, DisputeSide, End
from app.modules.task.work_states import ArbitrationChoice, ExceptionAction

__all__ = ["NOT_RESOLVED", "Entry", "ItemChoice", "Resolved", "Taken", "taken_answers"]

type ItemChoice = ArbitrationChoice | ExceptionAction | None
"""Whose side of an item was taken or what else became of it; ``None`` while nobody has decided."""


@dataclass(frozen=True, slots=True)
class Resolved:
    """What a project leader decided of a unit.

    Attributes:
        items: The numbers of the items he decided, in the order of ``Disputes.items``.
        customs: The answers he wrote himself, by output type. Every item of such an output type
            has the choice ``custom``.
    """

    items: frozenset[int] = frozenset()
    customs: Mapping[str, Output] = field(default_factory=dict, repr=False)


NOT_RESOLVED = Resolved()
"""A unit nobody has resolved anything of."""


@dataclass(frozen=True, slots=True)
class Entry:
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
class Taken:
    """What was taken for one output type, before it follows another.

    Attributes:
        output: The answer as it is so far; an open item counts as the annotator's.
        entries: Its entries; none when it is "unable to determine" or has one value.
        open_places: The entries of both sides of every open item.
        is_open: Whether an item is open.
        is_unknown: Whether that is the whole output type.
        is_custom: Whether the project leader wrote it.
        is_left_out: Whether it was left out as a whole, so that there is no answer.
    """

    output: Output
    entries: tuple[Entry, ...] = ()
    open_places: tuple[Any, ...] = ()
    is_open: bool = False
    is_unknown: bool = False
    is_custom: bool = False
    is_left_out: bool = False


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


def _custom(form: OutputRules, output: Output) -> Taken:
    """Return an answer the project leader wrote; nobody disputes any of it."""
    if output["bypassed"] or is_one_value(form.answer):
        return Taken(output, is_custom=True)
    entries = answer_entries(form.answer.presentation, output["value"])
    return Taken(output, tuple(Entry(each) for each in entries), is_custom=True)


def _whole(form: OutputRules, submitted: Output, chosen: _Chosen) -> Taken:
    """Return what was taken for an output type that is one item."""
    [(number, item, choice)] = chosen
    if choice == "exclude":
        nothing = {"value": None, "bypassed": False, "bypass_reason": ""}
        return Taken({"kind": item.output_type, **nothing}, is_left_out=True)
    side = _side(item, choice)
    if side is None:
        return Taken(submitted, is_open=True, is_unknown=True)
    output = _output(item.output_type, side)
    if side.value is None or is_one_value(form.answer):
        return Taken(output)
    ends = _ends(side)
    entries = answer_entries(form.answer.presentation, side.value)
    return Taken(
        output,
        tuple(Entry(each, ends.get(at, ()), number) for at, each in enumerate(entries)),
    )


def _entry(shape: OutputRules, number: int, side: DisputeSide, *, is_open: bool) -> Entry | None:
    """Return the entry one side has for an item, ``None`` when it has none."""
    if side.value is None:
        return None
    [value] = answer_entries(shape.answer.presentation, side.value)
    return Entry(value, _ends(side).get(0, ()), number, is_open)


def _entries(
    rules: OutputRules, submitted: Output, agreed: Mapping[int, tuple[End, ...]], chosen: _Chosen
) -> Taken:
    """Return what was taken entry by entry, in the annotator's order and then the reviewer's."""
    form = rules.answer
    if submitted["bypassed"] or is_one_value(form):
        return Taken(submitted)
    left = {
        entry_key(form, each): Entry(each, agreed.get(at, ()))
        for at, each in enumerate(answer_entries(form.presentation, submitted["value"]))
    }
    open_places: list[Any] = []
    for number, item, choice in chosen:
        if choice == "exclude":
            left.pop(item.item_key, None)
            continue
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
    # Scores are at least one: without any dimension left there is no answer.
    is_none = form.presentation == "scores" and not entries
    value = None if is_none else value_of(form.presentation, [each.value for each in entries])
    # What nobody changed is given back as it was submitted.
    output = submitted if not chosen else {**submitted, "value": value}
    return Taken(output, entries, tuple(open_places), is_open=bool(open_places))


def taken_answers(
    annotator: Sequence[Output],
    disputes: Disputes,
    choices: Sequence[ItemChoice],
    rules: AnswerRules,
    resolved: Resolved = NOT_RESOLVED,
) -> dict[str, Taken]:
    """Return what was taken for each output type of the task.

    Args:
        annotator: The submitted answer, every output type of the task.
        disputes: What is in dispute.
        choices: What was chosen for each of its items.
        rules: What the settings ask of an answer.
        resolved: What the project leader decided.
    """
    submitted = {each["kind"]: each for each in annotator}
    by_output: defaultdict[str, list[tuple[int, DisputeItem, ItemChoice]]] = defaultdict(list)
    for number, (item, choice) in enumerate(zip(disputes.items, choices, strict=True)):
        by_output[item.output_type].append((number, item, choice))
    found = {}
    for key, own in rules.outputs.items():
        chosen = by_output[key]
        if key in resolved.customs:
            found[key] = _custom(own, resolved.customs[key])
        elif any(item.is_whole for _, item, _ in chosen):
            found[key] = _whole(own, submitted[key], chosen)
        else:
            uses = {use.index: use.ends for use in disputes.agreed_relations.get(key, ())}
            found[key] = _entries(own, submitted[key], uses, chosen)
    return found
