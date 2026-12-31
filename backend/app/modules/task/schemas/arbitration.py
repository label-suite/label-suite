"""Schemas of ruling on a unit in dispute, and of what became of one (spec 04-02 §仲裁版面).

What is in dispute is worked out by the platform and given only to whoever can rule on it. An item
is sent back by its output type and its key as they came. What became of a unit that was ruled on
goes to every reviewer who may open it, without the reasons and without who decided.
``test_arbitration_schemas.py`` holds the list of the fields. None of them tells what else is on the
reviewer's side of an output type he could not decide (``relation_uses``).
"""

from typing import Annotated, Literal

from pydantic import AwareDatetime, Field

from app.core.schemas import RequestModel, ResponseModel
from app.modules.task.answer_revision import REVISION_MAX_LENGTH
from app.modules.task.decision_payload import Decision
from app.modules.task.schemas.annotation_answers import STARTED_AT_MIN, AnswerValue
from app.modules.task.work_states import ArbitrationChoice, RuledAs

__all__ = [
    "RULING_REASON_MAX_LENGTH",
    "AgreedRelationsData",
    "ArbitrationData",
    "ArbitrationItemData",
    "DisputeSideData",
    "ItemRulingRequest",
    "RelationUsesData",
    "ReviewArbitrationRequest",
    "RulingData",
    "RulingItemData",
    "SettledBy",
    "SettledOutcome",
]

RULING_REASON_MAX_LENGTH = 500
"""The most characters of a reason, counted in Unicode code points."""

type SettledOutcome = Literal["annotator", "reviewer", "custom", "excluded", "pending"]
"""What became of an item. ``pending`` is left to the project leader, who takes a side of it, writes
an answer of his own (``custom``) or leaves it out."""

type SettledBy = RuledAs | Literal["exception_pool"]
"""What the outcome rests on: who ruled, or what a project leader made of what that left."""


class RelationUsesData(ResponseModel):
    """Which ends of one relation use an entity of the answer the relation is from.

    Attributes:
        index: Which relation, from 0, in the value it comes with.
        ends: The ends that use one, at least one of the two.
    """

    index: Annotated[int, Field(ge=0)]
    ends: Annotated[list[Literal["subject", "object"]], Field(min_length=1)]


class DisputeSideData(ResponseModel):
    """What one of the two has for an item.

    Attributes:
        kind: Whether there is a value, the item is not there, or it is "unable to determine".
        value: The item alone in the shape of an answer, or the whole answer when the output type
            is one item; ``None`` unless ``kind`` is ``value``.
        relation_uses: Of a value of relations, those that use an entity; one that is not named
            stays whatever becomes of the entities.
    """

    kind: Literal["value", "absent", "undecidable"]
    value: AnswerValue
    relation_uses: list[RelationUsesData]


class ArbitrationItemData(ResponseModel):
    """One item in dispute.

    Attributes:
        output_type: The output type; to be sent back.
        item_key: Which item of it; to be sent back and not to be read.
        is_whole: Whether a value here is the whole answer to the output type, which then has no
            other item: one value, one dimension to score, or not decided.
        annotator: What the annotator has.
        reviewer: What the reviewer has.
        reviewer_decision: What the reviewer decided on the output type.
        reviewer_reason: Why; an empty text without one, ``None`` when he accepted it.
    """

    output_type: str
    item_key: str
    is_whole: bool
    annotator: DisputeSideData
    reviewer: DisputeSideData
    reviewer_decision: Decision
    reviewer_reason: str | None


class AgreedRelationsData(ResponseModel):
    """The relations of an output type nobody disputes that use an entity.

    Attributes:
        output_type: The output type.
        relation_uses: Which of them, counted in the submitted answer; at least one.
    """

    output_type: str
    relation_uses: Annotated[list[RelationUsesData], Field(min_length=1)]


class ArbitrationData(ResponseModel):
    """What can be ruled on.

    Attributes:
        items: The items in dispute, by output type and then in the order of the differences.
        agreed_relations: What is needed to tell which other relations leave with an entity.
    """

    items: list[ArbitrationItemData]
    agreed_relations: list[AgreedRelationsData]


class RulingItemData(ResponseModel):
    """What became of one item.

    Attributes:
        output_type: The output type.
        is_whole: Whether it is one item.
        item: The item alone in the shape of an answer; ``None`` when it is the whole output type,
            and for one that only the reviewer had and that was not taken, unless the caller
            reviewed the unit or ruled on it.
        outcome: What became of it.
        value: What holds now; ``None`` while it is left to the project leader or was left out. An
            answer the project leader wrote is that of the whole output type, and only with its
            first item.
        by: What that rests on.
    """

    output_type: str
    is_whole: bool
    item: AnswerValue
    outcome: SettledOutcome
    value: DisputeSideData | None
    by: SettledBy


class RulingData(ResponseModel):
    """What became of a unit that was ruled on and is not settled.

    Attributes:
        pending_count: How many items are left to the project leader.
        items: Every item, in the order it was ruled on.
    """

    pending_count: Annotated[int, Field(ge=0)]
    items: list[RulingItemData]


class ItemRulingRequest(RequestModel):
    """The ruling on one item.

    Attributes:
        output_type: Its output type, as it was read.
        item_key: Its key, as it was read.
        choice: Whose answer is taken; ``null`` when nothing was decided, which cannot be sent.
        reason: Why; an empty text without one.
    """

    output_type: str
    item_key: str
    choice: ArbitrationChoice | None
    reason: Annotated[str, Field(max_length=RULING_REASON_MAX_LENGTH)]


class ReviewArbitrationRequest(RequestModel):
    """The ruling on a whole unit.

    Attributes:
        review_revision: The ``review_revision`` the unit was read with.
        started_at: When the unit was opened, by the platform's clock.
        lead_time_ms: How long the page was visible since then; ``null`` when it was not
            measured. A number that cannot be right counts as not measured.
        items: Every item in dispute exactly once, in any order.
    """

    review_revision: Annotated[str, Field(max_length=REVISION_MAX_LENGTH)]
    started_at: Annotated[AwareDatetime, Field(ge=STARTED_AT_MIN, strict=True)]
    lead_time_ms: Annotated[int, Field(strict=True)] | None
    items: list[ItemRulingRequest]
