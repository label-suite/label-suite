"""What a ruling makes of the two answers, and which choices do not fit together.

Spec 04-02 §仲裁版面 clauses 4, 19 and 22, §最終例外池; annotation-arbitration D5. This is the
only place that says it. The browser tells the same before anything is sent, from what the platform
gives it; ``tests/contracts/final_answer_cases.json`` holds both to the same result.

- Every output type begins with the annotator's answer. The annotator's side of an item changes
  nothing, the reviewer's side takes its place, and what is not there is taken away.
- Relations come last: one leaves when an entity it uses is not there any more, whoever it is from
  and whether anybody disputed it. An entity is still there when any has its place. While an
  item is open, both of its places count as there.
- When the entities are "unable to determine" the relations are too, for the same reason.
- An item the project leader left out is on neither side any more, and an answer he wrote takes the
  place of the whole output type (final-exceptions E2, ``taken_answers``). Both ends of a relation
  he drew use an entity. Entities that were left out as a whole are none at all, which leaves no
  relation that uses one, and relations that were left out stay so whatever the entities are.

Pure functions that look at registered shapes and settings and never at the name of an output type
(Hard Rule 5).
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

from app.modules.task.answer_check import overlaps, placed
from app.modules.task.answer_diff import Output
from app.modules.task.answer_settings import AnswerRules
from app.modules.task.answer_values import value_of
from app.modules.task.custom_answer import Connectable
from app.modules.task.dispute_items import Disputes, entity_source, positions
from app.modules.task.taken_answers import (
    NOT_RESOLVED,
    Entry,
    ItemChoice,
    Resolved,
    Taken,
    taken_answers,
)

__all__ = [
    "NOT_RESOLVED",
    "FinalAnswer",
    "ItemChoice",
    "LeftAside",
    "LeftOut",
    "Misfit",
    "MisfitCode",
    "Resolved",
    "final_answer",
    "misfits",
    "ruled_answer",
    "settled_entities",
]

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
class LeftAside:
    """An item the project leader left out.

    Attributes:
        output_type: Its output type.
        item: The item alone, in the shape of an answer; ``None`` when it is the whole output type.
        only_reviewer: Whether the annotator does not have it, so that who had no part in the
            review must not be told which one it is.
    """

    output_type: str
    item: Mapping[str, Any] | None = field(repr=False)
    only_reviewer: bool


@dataclass(frozen=True, slots=True)
class FinalAnswer:
    """What the choices end with.

    Attributes:
        outputs: The answer to every output type as it is stored, in the settings' order; ``None``
            while an item is open.
        left_out: The relations that leave with an entity, in the order of the answer.
        undecidable_with: The output types that become "unable to determine" and the one whose
            entities they use.
        basis: Whose side was taken anywhere and by whom, each once.
        excluded: The items that were left out, in the order of ``Disputes.items``.
    """

    outputs: tuple[Output, ...] | None = field(repr=False)
    left_out: tuple[LeftOut, ...]
    undecidable_with: tuple[tuple[str, str], ...]
    basis: tuple[str, ...]
    excluded: tuple[LeftAside, ...] = ()

    @property
    def payload(self) -> dict[str, Any]:
        """What is stored of it (``annotation_final_answer.payload``).

        ``excluded`` is only there when an item was left out.

        Raises:
            ValueError: An item is open, so there is no final answer.
        """
        if self.outputs is None:
            raise ValueError("a unit with an open item has no final answer")
        excluded = [
            {
                "output_key": each.output_type,
                "item": None if each.item is None else dict(each.item),
                "only_reviewer": each.only_reviewer,
            }
            for each in self.excluded
        ]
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
        } | ({"excluded": excluded} if excluded else {})


def _overlapping(entries: Sequence[Entry]) -> set[int]:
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
    resolved: Resolved = NOT_RESOLVED,
) -> tuple[Misfit, ...]:
    """Return the items whose choices do not fit together, by item.

    Only two things are looked at: whether ranges overlap although they must not, and whether there
    are more labels than the task allows. An open item is left out of it, and an output type that is
    one item always fits, as does an answer the project leader wrote. The largest answer takes a
    while, so it is not to be called on the event loop.

    Args:
        annotator: The submitted answer, every output type of the task.
        disputes: What is in dispute.
        choices: What was chosen for each of its items.
        rules: What the settings ask of an answer.
        resolved: What the project leader decided.
    """
    found: list[Misfit] = []
    for key, taken in taken_answers(annotator, disputes, choices, rules, resolved).items():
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


def _follow(key: str, taken: Mapping[str, Taken], rules: AnswerRules) -> _Followed:
    own, source = taken[key], entity_source(key, rules)
    if source is None or own.is_left_out:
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
    there = [*(each.value for each in entities.entries), *entities.open_places]
    if own.is_custom:
        links = Connectable(there)
        gone = [each for each in own.entries if not links.has_both_ends(each.value)]
    else:
        places = positions(there)
        gone = [
            each
            for each in own.entries
            if not each.is_open and not positions(each.value[end] for end in each.ends) <= places
        ]
    if not gone:
        return _Followed(own.output)
    left = {id(each) for each in gone}
    kept = [each.value for each in own.entries if id(each) not in left]
    value = value_of(rules.outputs[key].answer.presentation, kept)
    return _Followed(
        {**own.output, "value": value}, tuple(LeftOut(key, each.value) for each in gone)
    )


def _basis(choices: Sequence[ItemChoice], resolved: Resolved) -> tuple[str, ...]:
    """Return what an answer rests on, each once: the rulings that still hold, then the leader."""
    ruled = {each for at, each in enumerate(choices) if at not in resolved.items}
    decided = {choices[at] for at in resolved.items}
    return (
        *(f"arbitration_{side}" for side in ("annotator", "reviewer") if side in ruled),
        *(f"exception_{how}" for how in ("annotator", "reviewer", "custom") if how in decided),
    )


def _excluded(disputes: Disputes, choices: Sequence[ItemChoice]) -> tuple[LeftAside, ...]:
    """Return what was left out, by the annotator's side of it when he has one."""
    found = []
    for item, choice in zip(disputes.items, choices, strict=True):
        if choice == "exclude":
            only_reviewer = item.annotator.kind == "absent"
            side = item.reviewer if only_reviewer else item.annotator
            shown = None if item.is_whole else side.value
            found.append(LeftAside(item.output_type, shown, only_reviewer))
    return tuple(found)


def final_answer(
    annotator: Sequence[Output],
    disputes: Disputes,
    choices: Sequence[ItemChoice],
    rules: AnswerRules,
    resolved: Resolved = NOT_RESOLVED,
) -> FinalAnswer:
    """Return what the choices end with, and what leaves because of them.

    What leaves is told for whatever is chosen so far. The choices have to fit together
    (``misfits``). The largest answer takes a while, so it is not to be called on the event loop.

    Args:
        annotator: The submitted answer, every output type of the task.
        disputes: What is in dispute.
        choices: What was chosen for each of its items.
        rules: What the settings ask of an answer.
        resolved: What the project leader decided.
    """
    taken = taken_answers(annotator, disputes, choices, rules, resolved)
    followed = {key: _follow(key, taken, rules) for key in rules.outputs}
    is_open = any(each.is_open for each in taken.values())
    return FinalAnswer(
        outputs=None if is_open else tuple(each.output for each in followed.values()),
        left_out=tuple(left for each in followed.values() for left in each.left_out),
        undecidable_with=tuple(
            (key, each.source) for key, each in followed.items() if each.source is not None
        ),
        basis=_basis(choices, resolved),
        excluded=_excluded(disputes, choices),
    )


def ruled_answer(
    annotator: Sequence[Output],
    disputes: Disputes,
    choices: Sequence[ItemChoice],
    rules: AnswerRules,
    resolved: Resolved = NOT_RESOLVED,
) -> tuple[Output, ...]:
    """Return the whole answer a ruling leaves that does not settle the unit.

    An open item counts as the annotator's, because nobody has changed it, and nothing leaves with
    an entity before the unit is settled.

    Args:
        annotator: The submitted answer, every output type of the task.
        disputes: What is in dispute.
        choices: What was chosen for each of its items.
        rules: What the settings ask of an answer.
        resolved: What the project leader decided.
    """
    return tuple(
        each.output
        for each in taken_answers(annotator, disputes, choices, rules, resolved).values()
    )


def settled_entities(
    output_type: str,
    annotator: Sequence[Output],
    disputes: Disputes,
    choices: Sequence[ItemChoice],
    rules: AnswerRules,
    resolved: Resolved = NOT_RESOLVED,
) -> tuple[Mapping[str, Any], ...] | None:
    """Return the entities a relation the project leader draws can connect now.

    They are those nobody disputes and those that were decided and are still there. One that is
    open is not among them, and there are none when the entities are open as a whole, "unable to
    determine" or left out.

    Args:
        output_type: The output type of the relations.
        annotator: The submitted answer, every output type of the task.
        disputes: What is in dispute.
        choices: What was chosen for each of its items.
        rules: What the settings ask of an answer.
        resolved: What the project leader decided.

    Returns:
        ``None`` when the output type takes no entities from another one of the task.
    """
    source = entity_source(output_type, rules)
    if source is None:
        return None
    entities = taken_answers(annotator, disputes, choices, rules, resolved)[source]
    return tuple(each.value for each in entities.entries if not each.is_open)
