"""What an annotator and a reviewer do not agree on, item by item.

Spec 04-02 §爭議項是推導出來的，不是存起來的; annotation-arbitration D3. This is the only place that
says what is in dispute. It is worked out whenever it is needed from the submitted answer and the
last review, and stored nowhere. There are as many items as ``review_outcome`` counted when the
review was sent, because both go by ``answer_diff.compare`` and take what cannot be decided for one
item.

A relation is said to use an entity when its end has the place of one in the answer of the same
side. The browser cannot tell that itself: of an output type the reviewer could not decide it never
sees what he had marked. So it is told, and nothing else about those entities.

Pure functions that look at registered shapes and never at the name of an output type (Hard Rule 5).
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

from app.modules.task.answer_diff import WHOLE, DiffItem, Output, compare, entry_key
from app.modules.task.answer_formats import AnswerFormat
from app.modules.task.answer_settings import AnswerRules
from app.modules.task.answer_values import answer_entries, entry_value, position
from app.modules.task.decision_payload import Decision

__all__ = [
    "ABSENT",
    "DisputeItem",
    "DisputeSide",
    "Disputes",
    "End",
    "RelationUse",
    "dispute_items",
    "entity_source",
    "positions",
]

type End = Literal["subject", "object"]
"""The part of a relation that can be an entity."""

_ENDS: tuple[End, ...] = ("subject", "object")

type Position = tuple[int | None, int | None, int, int]
"""The text a piece is in, by segment or by utterance, and where it begins and ends."""


@dataclass(frozen=True, slots=True)
class RelationUse:
    """Which ends of a relation use an entity.

    Attributes:
        index: Which relation of the value it stands with, from 0.
        ends: The ends, at least one.
    """

    index: int
    ends: tuple[End, ...]


@dataclass(frozen=True, slots=True)
class DisputeSide:
    """What one of the two has for an item.

    Attributes:
        kind: Whether there is a value, the item is not there, or it is "unable to determine".
        value: The item alone in the shape of an answer, or the whole value; else ``None``.
        uses: Of a value of relations, those that use an entity of the same side.
        bypass_reason: Why it is "unable to determine"; empty for what could not be decided, whose
            reason is that of the decision.
    """

    kind: Literal["value", "absent", "undecidable"]
    value: Mapping[str, Any] | None = field(default=None, repr=False)
    uses: tuple[RelationUse, ...] = ()
    bypass_reason: str = field(default="", repr=False)


ABSENT = DisputeSide("absent")
"""The side of whoever does not have the item."""


@dataclass(frozen=True, slots=True)
class DisputeItem:
    """One item in dispute.

    Attributes:
        output_type: Its output type.
        item_key: Which one of it, as ``answer_diff`` says; it holds text of the answer.
        annotator: What the annotator has.
        reviewer: What the reviewer has.
        decision: What the reviewer decided on the output type.
        reason: Why; ``None`` when he accepted it.
        is_whole: Whether a value here is the whole answer to the output type, so that there can
            never be another item of it: it has one value, or one dimension to score, or could not
            be decided.
    """

    output_type: str
    item_key: str = field(repr=False)
    annotator: DisputeSide
    reviewer: DisputeSide
    decision: Decision
    reason: str | None = field(repr=False)
    is_whole: bool


@dataclass(frozen=True, slots=True)
class Disputes:
    """Everything that is in dispute in a unit.

    Attributes:
        items: The items by output type, in the order of the settings, and then as the answers
            differ.
        agreed_relations: By output type, the relations nobody disputes that use an entity, counted
            in the annotator's answer; one without any is left out.
    """

    items: tuple[DisputeItem, ...]
    agreed_relations: Mapping[str, tuple[RelationUse, ...]]


def entity_source(output_type: str, rules: AnswerRules) -> str | None:
    """Return the output type of the task whose entities the relations of this one use, if any."""
    own = rules.outputs[output_type]
    follows = own.follows if own.answer.presentation == "relations" else None
    return follows if follows in rules.outputs else None


def positions(entries: Iterable[Mapping[str, Any]]) -> frozenset[Position]:
    """Return where some spans are; one without a place is nowhere."""
    return frozenset(at for each in entries if (at := position(each)) is not None)


def _entities(output: Output, form: AnswerFormat) -> frozenset[Position]:
    value = output["value"]
    return positions(() if value is None else answer_entries(form.presentation, value))


def _uses(
    relations: Iterable[Mapping[str, Any]], entities: frozenset[Position]
) -> tuple[RelationUse, ...]:
    found = []
    for index, relation in enumerate(relations):
        ends = tuple(end for end in _ENDS if position(relation[end]) in entities)
        if ends:
            found.append(RelationUse(index, ends))
    return tuple(found)


@dataclass(frozen=True, slots=True)
class _Sides:
    """The two answers to one output type and the places of the entities each may use.

    Without entities in the task there are none, and then nothing uses any. ``has_one_entry`` tells
    that an answer never has more than one, because there is one dimension to score.
    """

    form: AnswerFormat
    has_one_entry: bool
    annotator: Output
    review: Mapping[str, Any]
    annotators_entities: frozenset[Position]
    reviewers_entities: frozenset[Position]

    def _whole(self, output: Output, entities: frozenset[Position]) -> DisputeSide:
        if output["bypassed"]:
            return DisputeSide("undecidable", bypass_reason=output["bypass_reason"])
        value = output["value"]
        return DisputeSide("value", value, self._value_uses(value, entities)) if value else ABSENT

    def _entry(self, entry: Any, entities: frozenset[Position]) -> DisputeSide:
        if entry is None:
            return ABSENT
        value = entry_value(self.form.presentation, entry)
        return DisputeSide("value", value, self._value_uses(value, entities))

    def _value_uses(
        self, value: Mapping[str, Any], entities: frozenset[Position]
    ) -> tuple[RelationUse, ...]:
        return _uses(answer_entries("relations", value), entities) if entities else ()

    def differences(self) -> tuple[DiffItem, ...]:
        """Return what the answers differ in, as if everything had been decided."""
        return compare(self.annotator, self.review["answer"], self.form).items

    def item(self, diff: DiffItem | None) -> DisputeItem:
        """Return the item of a difference, or that of an output type that cannot be decided."""
        decision: Decision = self.review["decision"]
        if diff is None:
            annotator = self._whole(self.annotator, self.annotators_entities)
            reviewer = DisputeSide("undecidable")
        elif diff.item_key == WHOLE:
            annotator = self._whole(self.annotator, self.annotators_entities)
            reviewer = self._whole(self.review["answer"], self.reviewers_entities)
        else:
            annotator = self._entry(diff.before, self.annotators_entities)
            reviewer = self._entry(diff.after, self.reviewers_entities)
        return DisputeItem(
            output_type=self.annotator["kind"],
            item_key=WHOLE if diff is None else diff.item_key,
            annotator=annotator,
            reviewer=reviewer,
            decision=decision,
            reason=None if decision == "accept" else self.review["reason"],
            is_whole=self.has_one_entry or diff is None or diff.item_key == WHOLE,
        )

    def agreed(self, disputed: Sequence[DiffItem]) -> tuple[RelationUse, ...]:
        """Return the relations that use an entity and are the same on both sides."""
        value = self.annotator["value"]
        if value is None or not self.annotators_entities:
            return ()
        gone = {diff.item_key for diff in disputed}
        relations = answer_entries("relations", value)
        return tuple(
            use
            for use in _uses(relations, self.annotators_entities)
            if entry_key(self.form, relations[use.index]) not in gone
        )


def dispute_items(
    annotator: Sequence[Output], review: Sequence[Mapping[str, Any]], rules: AnswerRules
) -> Disputes:
    """Return what is in dispute after a review.

    The largest answer takes a while, so it is not to be called on the event loop.

    Args:
        annotator: The submitted answer, every output type of the task.
        review: The last review as it is stored (``ReviewOutcome.payload``), one entry each.
        rules: What the settings ask of an answer.

    Raises:
        KeyError: An output type of the task is missing on one side; corrupt data.
    """
    submitted = {each["kind"]: each for each in annotator}
    reviews = {each["output_key"]: each for each in review}
    items: list[DisputeItem] = []
    agreed: dict[str, tuple[RelationUse, ...]] = {}
    for key, own in rules.outputs.items():
        source, entities = entity_source(key, rules), (frozenset[Position](),) * 2
        if source is not None:
            form = rules.outputs[source].answer
            both = submitted[source], reviews[source]["answer"]
            entities = _entities(both[0], form), _entities(both[1], form)
        one_entry = own.answer.presentation == "scores" and len(rules.dimensions[key]) == 1
        sides = _Sides(own.answer, one_entry, submitted[key], reviews[key], *entities)
        if sides.review["decision"] == "bypass":
            items.append(sides.item(None))
            continue
        differences = sides.differences()
        items += [sides.item(diff) for diff in differences]
        if not any(diff.item_key == WHOLE for diff in differences) and (
            uses := sides.agreed(differences)
        ):
            agreed[key] = uses
    return Disputes(tuple(items), agreed)
