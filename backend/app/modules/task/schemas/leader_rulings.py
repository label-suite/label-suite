"""Schemas of what a project leader rules on, and of the list of the exception pool.

Spec 03-03 §負責人裁定, §最終例外池; leader-rulings.

A list has neither an answer nor a reason of a unit in dispute. One unit has what an arbiter would
get, unless the caller still has to annotate the item himself: then only how many items there are.
Nothing tells of a review nobody sent, of ground truth or of a split (Hard Rule 6).
``test_leader_ruling_schemas.py`` holds the list of the fields.
"""

import uuid
from typing import Annotated, Literal

from pydantic import Field

from app.core.schemas import PaginatedResponse, ResponseModel, Timestamp
from app.modules.task.schemas.annotation_workspace import (
    AnnotationWorkspaceOutputTypeData,
    ItemFieldData,
)
from app.modules.task.schemas.arbitration import ArbitrationData
from app.modules.task.schemas.exceptions import ExceptionPersonData
from app.modules.task.schemas.review_workspace import ReviewedOutputData
from app.modules.task.work_states import RuledAs

__all__ = [
    "FinalExceptionData",
    "HiddenItemsData",
    "LeaderRulingData",
    "LeaderRulingListData",
    "LeaderRulingPageData",
    "LeaderRulingUnitData",
    "RulingOpening",
]

type RulingOpening = Literal["no_arbiter", "arbiters_involved", "none"]
"""Why a project leader rules: no arbiter can be used, or each of them is a party to the units that
are listed. ``none`` is that there are arbiters and no such unit."""


class LeaderRulingListData(ResponseModel):
    """One review unit that waits for the project leader's ruling.

    Attributes:
        unit_id: The unit, for the address.
        dataset_item_id: The item of the dataset.
        sample_id: What that is called.
        annotator: Whose work it is.
        reviewer: Who sent its last review.
        item_count: How many items are in dispute.
        is_blocked: Whether he has to submit his own annotation of the item first.
    """

    unit_id: uuid.UUID
    dataset_item_id: uuid.UUID
    sample_id: str
    annotator: ExceptionPersonData
    reviewer: ExceptionPersonData
    item_count: Annotated[int, Field(ge=1)]
    is_blocked: bool


class LeaderRulingPageData(PaginatedResponse[LeaderRulingListData]):
    """A page of the units that wait for the project leader's ruling; the total counts units.

    Attributes:
        item_count: How many items are in dispute in all of them.
        opening: Why he rules.
        output_types: The output types frozen for the stage; empty when the settings are
            incomplete.
        item_names: The names of a pair's two inputs; none when the input is no pair.
    """

    item_count: Annotated[int, Field(ge=0)]
    opening: RulingOpening
    output_types: list[AnnotationWorkspaceOutputTypeData]
    item_names: list[str]


class HiddenItemsData(ResponseModel):
    """How many items of an output type are in dispute, and nothing else of them.

    Attributes:
        output_type: The output type.
        count: How many.
    """

    output_type: str
    count: Annotated[int, Field(ge=1)]


class LeaderRulingUnitData(ResponseModel):
    """One unit the project leader can rule on.

    Attributes:
        unit_id: The unit.
        fields: The question: its inputs and references.
        answer: The submitted annotation, one entry per output type in the settings' order.
        review_revision: What to send with the ruling.
        arbitration: What is in dispute.
        hidden_items: How many items there are instead of those three, which are then ``None``.
        is_blocked: Whether he has to submit his own annotation of the item first.
    """

    unit_id: uuid.UUID
    fields: list[ItemFieldData]
    answer: list[ReviewedOutputData] | None
    review_revision: str | None
    arbitration: ArbitrationData | None
    hidden_items: list[HiddenItemsData]
    is_blocked: bool


class LeaderRulingData(ResponseModel):
    """What a ruling left; the same whether it was sent now or before.

    Attributes:
        state: The state the ruling left the unit in, whatever has become of it since.
        exception_count: How many items it left to be resolved.
    """

    state: Literal["finalized", "disputed"]
    exception_count: Annotated[int, Field(ge=0)]


class FinalExceptionData(ResponseModel):
    """One row of the exception pool.

    Attributes:
        exception_id: The item, for the address.
        sample_id: What the item of the dataset is called.
        output_type: The output type.
        annotator: Who annotated the unit.
        reviewer: Who sent its last review.
        ruled_as: As what somebody took neither side.
        arbiter: Who that was, when it was an arbiter; a project leader is not named.
        reason: Why; an empty text without one, and ``None`` while the row is blocked.
        entered_at: When.
        is_blocked: Whether he has to submit his own annotation of the item first.
    """

    exception_id: uuid.UUID
    sample_id: str
    output_type: str
    annotator: ExceptionPersonData
    reviewer: ExceptionPersonData
    ruled_as: RuledAs
    arbiter: ExceptionPersonData | None
    reason: str | None
    entered_at: Timestamp
    is_blocked: bool
