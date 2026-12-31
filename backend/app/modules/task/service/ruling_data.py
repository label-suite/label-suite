"""What is in dispute in a unit and what became of it, as a response tells it (service layer).

``arbitration_data`` is only for who can rule on the unit now: it has both sides and the reviewer's
reason. ``ruling_data`` is for every reviewer who may open a unit that was ruled on, and has neither
a reason nor a name (Hard Rule 6; annotation-arbitration system-design §誰看得到什麼).
"""

from collections.abc import Mapping
from typing import Any, Literal, cast

from app.modules.task.answer_diff import Output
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
from app.modules.task.schemas.review_workspace import (
    ReviewedOutputData,
    RuledByRole,
    SettledBasis,
)
from app.modules.task.service.unit_rulings import UnitRulings
from app.modules.task.work_states import ArbitrationChoice, ExceptionAction, RuledAs

__all__ = [
    "arbitration_data",
    "basis_of",
    "outcome_of",
    "ruling_data",
    "ruling_role",
    "submitted_outputs",
]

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


def submitted_outputs(unit: UnitRulings) -> list[ReviewedOutputData]:
    """Return the submitted annotation, every output type, for a project leader."""
    return [
        ReviewedOutputData(
            output_type=each["kind"],
            value=each["value"],
            bypassed=each["bypassed"],
            bypass_reason=each["bypass_reason"],
            answer_mark=None,
        )
        for each in unit.annotator
    ]


def ruling_role(ruled_as: RuledAs) -> RuledByRole:
    """Return in which part somebody ruled, without the reason why it was he."""
    return "arbiter" if ruled_as == "arbiter" else "project_leader"


def basis_of(kept: str, ruled_as: RuledAs) -> SettledBasis:
    """Return what an item rests on as a response has it.

    The final answer keeps a ruling as an arbitration, whoever ruled, so that the program of before
    can read it; the votes know who it was.

    Args:
        kept: The basis as ``final_answer`` keeps it.
        ruled_as: As what somebody ruled on the unit.
    """
    decided, _, side = kept.partition("_")
    if decided != "arbitration" or ruled_as == "arbiter":
        return cast(SettledBasis, kept)
    return cast(SettledBasis, f"leader_{side}_{ruled_as.removeprefix('leader_')}")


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


type _Choice = ArbitrationChoice | ExceptionAction


def _named(item: DisputeItem, choice: _Choice, *, sees_all: bool) -> AnswerValue:
    """Return which item it is, ``None`` when the output type says so or it may not be told."""
    if item.is_whole:
        return None
    if item.annotator.value is not None:
        return _value(item.annotator.value)
    return _value(item.reviewer.value) if sees_all or choice == "reviewer" else None


def _holds(item: DisputeItem, choice: _Choice, custom: Output | None) -> DisputeSideData | None:
    """Return what holds of an item now, ``None`` when it is open or was left out.

    ``custom`` is the project leader's own answer to the output type, for the one item that tells
    it. No entity is spoken of any more: nothing is left to work out in advance.
    """
    if choice == "custom" and custom is not None:
        kind: Literal["value", "undecidable"] = "undecidable" if custom["bypassed"] else "value"
        return DisputeSideData(kind=kind, value=_value(custom["value"]), relation_uses=[])
    if choice not in ("annotator", "reviewer"):
        return None
    side = item.reviewer if choice == "reviewer" else item.annotator
    return DisputeSideData(kind=side.kind, value=_value(side.value), relation_uses=[])


def ruling_data(unit: UnitRulings, *, sees_all: bool) -> RulingData:
    """Return what became of a unit that was ruled on.

    Args:
        unit: The unit, with its votes and what was resolved since.
        sees_all: Whether the caller reviewed the unit or ruled on it. Anybody else is not told
            which item it is that only the reviewer had and nobody took.

    Raises:
        ValueError: There is not one vote per item; corrupt data.
    """
    now, customs = unit.standing(), dict(unit.standing().resolved.customs)
    items, ruled_as = [], unit.votes[0].ruled_as
    for number, (item, choice) in enumerate(zip(unit.disputes.items, now.choices, strict=True)):
        # An answer to a whole output type is told once, with its first item.
        custom = customs.pop(item.output_type, None)
        items.append(
            RulingItemData(
                output_type=item.output_type,
                is_whole=item.is_whole,
                item=_named(item, choice, sees_all=sees_all),
                outcome=outcome_of(choice),
                value=_holds(item, choice, custom),
                by="exception_pool" if number in now.resolved.items else ruled_as,
            )
        )
    return RulingData(pending_count=now.choices.count("neither"), items=items)
