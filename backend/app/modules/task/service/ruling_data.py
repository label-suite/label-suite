"""What is in dispute in a unit and what became of it, as a response tells it (service layer).

``arbitration_data`` is only for who can rule on the unit now: it has both sides and the reviewer's
reason. ``ruling_data`` is for every reviewer who may open a unit that was ruled on, and has neither
a reason nor a name (Hard Rule 6; annotation-arbitration system-design §誰看得到什麼).
"""

from collections.abc import Mapping
from typing import Any, cast

from app.modules.task.dispute_items import DisputeItem, DisputeSide, RelationUse
from app.modules.task.schemas.annotation_answers import AnswerValue
from app.modules.task.schemas.arbitration import (
    AgreedRelationsData,
    ArbitrationData,
    ArbitrationItemData,
    DisputeSideData,
    RelationUsesData,
    RulingData,
    RulingItemData,
    SettledOutcome,
)
from app.modules.task.service.unit_rulings import UnitRulings
from app.modules.task.work_states import ArbitrationChoice, ExceptionAction

__all__ = ["arbitration_data", "outcome_of", "ruling_data"]

_OUTCOMES: Mapping[ArbitrationChoice | ExceptionAction, SettledOutcome] = {
    "annotator": "annotator",
    "reviewer": "reviewer",
    "neither": "pending",
    "custom": "custom",
    "exclude": "excluded",
}


def outcome_of(choice: ArbitrationChoice | ExceptionAction) -> SettledOutcome:
    """Return how a response calls what became of an item."""
    return _OUTCOMES[choice]


def _uses(uses: tuple[RelationUse, ...]) -> list[RelationUsesData]:
    return [RelationUsesData(index=use.index, ends=list(use.ends)) for use in uses]


def _value(value: Mapping[str, Any] | None) -> AnswerValue:
    """Return a value as a response has it: published as one of the shapes, given back as it is."""
    return cast(AnswerValue, value)


def _side(side: DisputeSide) -> DisputeSideData:
    return DisputeSideData(kind=side.kind, value=_value(side.value), relation_uses=_uses(side.uses))


def arbitration_data(unit: UnitRulings) -> ArbitrationData:
    """Return what can be ruled on in a unit nobody has ruled on."""
    return ArbitrationData(
        items=[
            ArbitrationItemData(
                output_type=item.output_type,
                item_key=item.item_key,
                is_whole=item.is_whole,
                annotator=_side(item.annotator),
                reviewer=_side(item.reviewer),
                reviewer_decision=item.decision,
                reviewer_reason=item.reason,
            )
            for item in unit.disputes.items
        ],
        agreed_relations=[
            AgreedRelationsData(output_type=output_type, relation_uses=_uses(uses))
            for output_type, uses in unit.disputes.agreed_relations.items()
        ],
    )


def _named(item: DisputeItem, choice: ArbitrationChoice, *, sees_all: bool) -> AnswerValue:
    """Return which item it is, ``None`` when the output type says so or it may not be told."""
    if item.is_whole:
        return None
    if item.annotator.value is not None:
        return _value(item.annotator.value)
    return _value(item.reviewer.value) if sees_all or choice == "reviewer" else None


def ruling_data(unit: UnitRulings, *, sees_all: bool) -> RulingData:
    """Return what became of a unit that was ruled on.

    Args:
        unit: The unit, with its votes.
        sees_all: Whether the caller reviewed the unit or ruled on it. Anybody else is not told
            which item it is that only the reviewer had and nobody took.

    Raises:
        ValueError: There is not one vote per item; corrupt data.
    """
    items = []
    for item, vote in zip(unit.disputes.items, unit.votes, strict=True):
        is_open = vote.choice == "neither"
        taken = item.reviewer if vote.choice == "reviewer" else item.annotator
        items.append(
            RulingItemData(
                output_type=item.output_type,
                is_whole=item.is_whole,
                item=_named(item, vote.choice, sees_all=sees_all),
                outcome=outcome_of(vote.choice),
                # Nothing is left to work out in advance, so no entity is spoken of any more.
                value=None
                if is_open
                else DisputeSideData(kind=taken.kind, value=_value(taken.value), relation_uses=[]),
                by="arbiter",
            )
        )
    return RulingData(
        pending_count=sum(vote.choice == "neither" for vote in unit.votes), items=items
    )
