"""Schemas of the exception pool (spec 04-02 §例外處置畫面的外殼, §最終例外池是最後一道出口).

What an arbiter took neither side of is resolved by a project leader, one item at a time. He gets
both sides, both reasons and the names of who annotated, reviewed and ruled. Nothing here is of an
account but its name, and nothing tells of ground truth, of a split or of a review nobody sent
(Hard Rule 6). ``test_exception_schemas.py`` holds the list of the fields.
"""

import uuid
from typing import Annotated, Literal

from pydantic import AfterValidator, AwareDatetime, Field, model_validator

from app.core.schemas import RequestModel, ResponseModel
from app.modules.task.decision_payload import Decision
from app.modules.task.schemas.annotation_answers import STARTED_AT_MIN, AnswerMark, AnswerValue
from app.modules.task.schemas.annotation_workspace import (
    AnnotationWorkspaceOutputTypeData,
    ItemFieldData,
)
from app.modules.task.schemas.arbitration import (
    AgreedRelationsData,
    DisputeSideData,
    SettledOutcome,
)
from app.modules.task.schemas.review_workspace import (
    ReviewAnnotatorData,
    ReviewedOutputData,
    ReviewGuidelineGroupData,
)
from app.modules.task.work_states import ExceptionAction, RuledAs, RunType

__all__ = [
    "RESOLUTION_REASON_MAX_LENGTH",
    "CustomAnswerOfferData",
    "ExceptionCustomAnswerRequest",
    "ExceptionDisputeData",
    "ExceptionItemContentData",
    "ExceptionItemData",
    "ExceptionPersonData",
    "ExceptionResolutionData",
    "ExceptionResolutionRequest",
    "ExceptionRulerData",
    "ExceptionWorkspaceData",
    "SettledCustomData",
]

RESOLUTION_REASON_MAX_LENGTH = 500
"""The most characters of a reason, counted in Unicode code points."""


class ExceptionWorkspaceData(ResponseModel):
    """The frame of the workspace of a project leader who resolves exceptions.

    Attributes:
        task_name: The task name.
        run_type: The stage.
        round_no: The dry-run round; ``None`` for the official run.
        output_types: The output types frozen for the stage; empty when the settings are
            incomplete.
        item_names: The names of a pair's two inputs; none when the input is no pair.
        guideline_id: The version of the instructions the run was published with.
        guideline_groups: The instructions for annotators, then those for reviewers.
        pending_count: How many items are left to resolve, those he cannot open yet included.
        first_id: The first one he can open; ``None`` when there is none.
    """

    task_name: str
    run_type: RunType
    round_no: Annotated[int, Field(ge=1)] | None
    output_types: list[AnnotationWorkspaceOutputTypeData]
    item_names: list[str]
    guideline_id: uuid.UUID | None
    guideline_groups: Annotated[list[ReviewGuidelineGroupData], Field(min_length=2, max_length=2)]
    pending_count: Annotated[int, Field(ge=0)]
    first_id: uuid.UUID | None


class ExceptionItemData(ResponseModel):
    """One row of the list of what is left to resolve.

    Attributes:
        exception_id: The item, for the address.
        unit_id: The review unit it is of.
        dataset_item_id: The item of the dataset.
        sample_id: What that is called.
        position: The place in the list, from 1.
        summary: What it is about; ``None`` when there is no text to show.
        item_exception_count: How many rows are of the same item of the dataset.
        annotator: Whose work it is.
        output_type: The output type.
        item: Which item of it, in the shape of an answer and without a word on whose side it is;
            ``None`` when the whole output type is one, and while the row is blocked.
        is_blocked: Whether he has to submit his own annotation of the item first.
    """

    exception_id: uuid.UUID
    unit_id: uuid.UUID
    dataset_item_id: uuid.UUID
    sample_id: str
    position: Annotated[int, Field(ge=1)]
    summary: str | None
    item_exception_count: Annotated[int, Field(ge=1)]
    annotator: ReviewAnnotatorData
    output_type: str
    item: AnswerValue
    is_blocked: bool


class ExceptionPersonData(ResponseModel):
    """Somebody who had a part in the unit; no Email, account or sign-in name.

    Attributes:
        name: The name; ``None`` once the account is deleted.
        short_code: Six characters to tell two of one name apart; ``None`` when nobody shares it.
        deleted_code: The code of a deleted account; exactly one of it and ``name`` is there.
    """

    name: str | None
    short_code: str | None
    deleted_code: str | None


class ExceptionRulerData(ExceptionPersonData):
    """Who took neither side.

    Attributes:
        role: The part in which he ruled.
        ruled_as: The same with the reason why a project leader had to.
    """

    role: Literal["arbiter", "project_leader"]
    ruled_as: RuledAs


class ExceptionDisputeData(ResponseModel):
    """One item that was in dispute and what became of it so far.

    Attributes:
        output_type: The output type.
        is_whole: Whether a value here is the whole answer to the output type.
        annotator: What the annotator has.
        reviewer: What the reviewer has.
        reviewer_decision: What the reviewer decided on the output type.
        reviewer_reason: Why; an empty text without one, ``None`` when he accepted it.
        outcome: What became of it; ``pending`` while it waits for the project leader.
    """

    output_type: str
    is_whole: bool
    annotator: DisputeSideData
    reviewer: DisputeSideData
    reviewer_decision: Decision
    reviewer_reason: str | None
    outcome: SettledOutcome


class SettledCustomData(ResponseModel):
    """An output type whose answer a project leader wrote himself.

    Attributes:
        output_type: The output type.
        value: The whole answer; ``None`` when it is "unable to determine".
        bypassed: Whether it is.
    """

    output_type: str
    value: AnswerValue
    bypassed: bool


class CustomAnswerOfferData(ResponseModel):
    """Whether he may write an answer of his own.

    Attributes:
        is_offered: Whether he may.
        refused_because: Why not: it is a dry run, or an item of the output type was left out.
    """

    is_offered: bool
    refused_because: Literal["dry_run", "excluded"] | None


class ExceptionItemContentData(ResponseModel):
    """One item that is left to resolve, with everything the screen works out from it.

    Attributes:
        exception_id: The item.
        unit_id: The review unit it is of.
        dataset_item_id: The item of the dataset.
        sample_id: What that is called.
        position: The place in the list, from 1.
        item: The question: its inputs and references.
        answer: The submitted annotation, one entry per output type in the settings' order.
        annotator: Who annotated the unit.
        reviewer: Who sent its last review.
        ruler: Who took neither side.
        ruling_reason: Why; an empty text without a reason.
        resolution_revision: How often the unit was resolved; to be sent back.
        open_item: Which one of ``items`` this is, from 0.
        items: Every item of the unit that was in dispute, in the order it was ruled on.
        agreed_relations: What is needed to tell which other relations leave with an entity.
        settled_custom: The output types that have an answer of a project leader's own.
        connectable_entities: What an answer of his own can connect when the item is of relations;
            ``None`` when it is not or he may write none, and empty when there is nothing.
        custom_answer: Whether he may write one.
    """

    exception_id: uuid.UUID
    unit_id: uuid.UUID
    dataset_item_id: uuid.UUID
    sample_id: str
    position: Annotated[int, Field(ge=1)]
    item: list[ItemFieldData]
    answer: list[ReviewedOutputData]
    annotator: ExceptionPersonData
    reviewer: ExceptionPersonData
    ruler: ExceptionRulerData
    ruling_reason: str
    resolution_revision: Annotated[int, Field(ge=0)]
    open_item: Annotated[int, Field(ge=0)]
    items: list[ExceptionDisputeData]
    agreed_relations: list[AgreedRelationsData]
    settled_custom: list[SettledCustomData]
    connectable_entities: list[AnswerMark] | None
    custom_answer: CustomAnswerOfferData


class ExceptionCustomAnswerRequest(RequestModel):
    """The whole answer to one output type, written by the project leader.

    Attributes:
        value: The answer; ``null`` when it is "unable to determine".
        bypassed: Whether it is; no reason of its own is asked for.
    """

    value: AnswerValue = Field(repr=False)
    bypassed: Annotated[bool, Field(strict=True)]


def _storable(text: str) -> str:
    """Refuse the character PostgreSQL cannot store (``request_body``)."""
    if "\x00" in text:
        raise ValueError("a text cannot hold U+0000")
    return text


class ExceptionResolutionRequest(RequestModel):
    """How a project leader resolves one item.

    Attributes:
        resolution_revision: The ``resolution_revision`` the item was read with.
        action: Whose answer is taken, that he wrote one himself, or that it is left out.
        reason: Why; an empty text without one.
        custom_answer: What he wrote, exactly when ``action`` is ``custom``.
        started_at: When the item was opened, by the platform's clock.
        lead_time_ms: How long the page was visible since then; ``null`` when it was not
            measured. A number that cannot be right counts as not measured.
    """

    resolution_revision: Annotated[int, Field(ge=0, strict=True)]
    action: ExceptionAction
    reason: Annotated[
        str,
        Field(max_length=RESOLUTION_REASON_MAX_LENGTH, repr=False),
        AfterValidator(_storable),
    ]
    custom_answer: ExceptionCustomAnswerRequest | None
    started_at: Annotated[AwareDatetime, Field(ge=STARTED_AT_MIN, strict=True)]
    lead_time_ms: Annotated[int, Field(strict=True)] | None

    @model_validator(mode="after")
    def _answer_with_custom_alone(self) -> "ExceptionResolutionRequest":
        if (self.custom_answer is not None) != (self.action == "custom"):
            raise ValueError("an answer comes with custom and with nothing else")
        return self


class ExceptionResolutionData(ResponseModel):
    """Where to go on; the same whether the item was resolved now or by the same request before.

    Attributes:
        pending_count: How many items of the stage are left, those he cannot open yet included.
        next_id: The next one he can open: of the same unit first, then in the list's order.
        has_blocked: Whether everything that is left waits for his own annotation.
    """

    pending_count: Annotated[int, Field(ge=0)]
    next_id: uuid.UUID | None
    has_blocked: bool
