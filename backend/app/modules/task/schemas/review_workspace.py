"""Schemas of a reviewer's side of the annotation workspace (spec 04-02; annotation-review-unit).

A reviewer has schemas of his own, so that nothing of a review can get into what an annotator
reads. Shared are only the form of a question, of the settings, of the files and of an answer.
Every field is listed on purpose and ``test_review_schemas.py`` holds the same list. None of them
tells whom a unit belongs to, whether another reviewer did anything, how often or when somebody
submitted, or anything of the test set (Hard Rule 6).
"""

import uuid
from typing import Annotated, Literal

from pydantic import Field, model_validator

from app.core.schemas import RequestModel, ResponseModel, Timestamp
from app.modules.task.answer_revision import REVISION_MAX_LENGTH
from app.modules.task.decision_payload import Decision
from app.modules.task.review_branch import UnitBranch
from app.modules.task.schemas.annotation_answers import AnswerMark, AnswerValue
from app.modules.task.schemas.annotation_workspace import (
    AnnotationWorkspaceOutputTypeData,
    GuidelineFileData,
    ItemFieldData,
)
from app.modules.task.schemas.arbitration import ArbitrationData, RulingData
from app.modules.task.schemas.settings import GuidelineGroup
from app.modules.task.work_states import ArbitrationChoice, ReviewUnitState

__all__ = [
    "ConflictDecision",
    "REVIEW_DRAFT_REQUEST_MAX_BYTES",
    "REVIEW_REASON_MAX_LENGTH",
    "OwnReviewData",
    "OwnReviewOutputData",
    "ReviewAnnotatorData",
    "ReviewConflictData",
    "ReviewConflictStepData",
    "ReviewCurrentUnitData",
    "ReviewDecisionData",
    "ReviewDecisionRequest",
    "ReviewDraftData",
    "ReviewDraftRequest",
    "ReviewDraftSavedData",
    "ReviewFinalCardData",
    "ReviewFinalResultData",
    "ReviewGuidelineGroupData",
    "ReviewLeftOutData",
    "ReviewRemainingData",
    "ReviewRoute",
    "ReviewUndecidableWithData",
    "ReviewWorkspaceData",
    "ReviewWorkspaceSampleData",
    "ReviewWorkspaceUnitContentData",
    "ReviewWorkspaceUnitData",
    "ReviewedAnswerData",
    "ReviewedOutputData",
    "SettledBasis",
]

REVIEW_DRAFT_REQUEST_MAX_BYTES = 256 * 1024
"""The largest body that saves decisions; they and their reasons are far smaller."""

REVIEW_REASON_MAX_LENGTH = 500
"""The most characters of a reason, counted in Unicode code points."""

type ReviewRoute = Literal["direct", "revised", "arbitration", "exception"]
"""The way a unit was settled: its first review accepted everything, its reviewer changed his
review until it did, somebody ruled on it, or the project leader resolved what was left. Who ruled
is told by ``ruled_as``."""

type SettledBasis = Literal[
    "arbitration_annotator",
    "arbitration_reviewer",
    "leader_annotator_no_arbiter",
    "leader_reviewer_no_arbiter",
    "leader_annotator_arbiters_involved",
    "leader_reviewer_arbiters_involved",
    "exception_annotator",
    "exception_reviewer",
    "exception_custom",
]
"""What an item of the final answer rests on: who decided and whose answer was taken. A project
leader who ruled did so because there was no arbiter or because every arbiter was a party."""

type RuledByRole = Literal["arbiter", "project_leader"]
"""In which part somebody ruled on a unit."""

type ConflictDecision = Decision | ArbitrationChoice | Literal["custom", "excluded"]
"""What a reviewer, an arbiter or the project leader decided on an item."""


class ReviewAnnotatorData(ResponseModel):
    """The annotator whose work a unit is; no Email, account or sign-in name.

    Attributes:
        annotator_id: The annotator's membership of the task, for the address.
        name: The name; ``None`` once the account is deleted.
        code: Six characters: of a deleted account, or to tell two of one name apart who both
            submitted the item. ``None`` when the name is enough.
    """

    annotator_id: uuid.UUID
    name: str | None
    code: str | None


class ReviewGuidelineGroupData(ResponseModel):
    """The instructions for one group.

    Attributes:
        group: Whom they are for.
        text: The text; empty when there is none.
        files: The files, in upload order.
    """

    group: GuidelineGroup
    text: str
    files: list[GuidelineFileData]


class ReviewCurrentUnitData(ResponseModel):
    """What to open.

    Attributes:
        unit_id: The unit; ``None`` when the annotator has not submitted anything yet, and then
            there is nothing more to read.
        branch: Only without a unit: what the screen says instead.
        dataset_item_id: The item.
        sample_id: What the item is called.
        annotator: Whose work it is; ``None`` when no annotator was asked for and nobody has
            submitted the item.
        position: The unit's place in the reviewer's left column, from 1; ``None`` when it is not
            in there.
    """

    unit_id: uuid.UUID | None
    branch: Literal["empty", "off_roster"] | None
    dataset_item_id: uuid.UUID
    sample_id: str
    annotator: ReviewAnnotatorData | None
    position: Annotated[int, Field(ge=1)] | None


class ReviewWorkspaceData(ResponseModel):
    """The frame of the workspace of a reviewer.

    Attributes:
        task_name: The task name.
        output_types: The output types frozen for the stage; empty when the settings are
            incomplete.
        item_names: The names of a pair's two inputs; none when the input is no pair.
        round_no: The dry-run round; ``None`` for the official run.
        unit_count: How many units the left column has.
        submitted_count: How many of them the reviewer has sent a review of.
        guideline_id: The version of the instructions the run was published with; ``None``
            before the stage has a run.
        guideline_groups: The instructions for annotators, then those for reviewers.
        current: What to open; ``None`` when the reviewer has no unit and the address names none.
    """

    task_name: str
    output_types: list[AnnotationWorkspaceOutputTypeData]
    item_names: list[str]
    round_no: Annotated[int, Field(ge=1)] | None
    unit_count: Annotated[int, Field(ge=0)]
    submitted_count: Annotated[int, Field(ge=0)]
    guideline_id: uuid.UUID | None
    guideline_groups: Annotated[list[ReviewGuidelineGroupData], Field(min_length=2, max_length=2)]
    current: ReviewCurrentUnitData | None


class ReviewWorkspaceSampleData(ResponseModel):
    """What the units of one item have in common, the same in each of their rows.

    Attributes:
        dataset_item_id: The item; its rows stand together and may go on on the next page.
        sample_id: What it is called.
        unit_count: How many rows it has in the whole left column.
        summary: What it is about, at most 1,000 characters and then "…"; ``None`` when there is
            no text to show.
        turn_count: How many turns the thread has the summary comes from, else ``None``.
        speaker_count: How many people speak in that thread, else ``None``.
    """

    dataset_item_id: uuid.UUID
    sample_id: str
    unit_count: Annotated[int, Field(ge=1)]
    summary: str | None
    turn_count: int | None
    speaker_count: int | None


class ReviewWorkspaceUnitData(ResponseModel):
    """One row of the left column.

    Attributes:
        unit_id: The unit.
        position: Its place in the column, from 1.
        annotator: Whose work it is.
        state: How far it is.
        blocked: Whether the reviewer has to submit his own annotation of the item first.
        sample: The item.
    """

    unit_id: uuid.UUID
    position: Annotated[int, Field(ge=1)]
    annotator: ReviewAnnotatorData
    state: ReviewUnitState
    blocked: bool
    sample: ReviewWorkspaceSampleData


class ReviewedOutputData(ResponseModel):
    """What the annotator submitted for one output type.

    Attributes:
        output_type: The ``key`` of an output type of the frame.
        value: The answer; ``None`` when it was bypassed.
        bypassed: Whether it is "unable to determine".
        bypass_reason: Why; an empty text when it was not bypassed.
        answer_mark: What to send with a decision on it; ``None`` when nothing can be decided.
    """

    output_type: str
    value: AnswerValue
    bypassed: bool
    bypass_reason: str
    answer_mark: str | None


class ReviewedAnswerData(ResponseModel):
    """The annotation under review, as it was submitted last.

    Attributes:
        revision: Which version it is; it tells nothing but whether two are the same.
        outputs: The answers in the settings' order.
    """

    revision: str
    outputs: list[ReviewedOutputData]


class ReviewDecisionData(ResponseModel):
    """One decision that was saved and can be restored.

    Attributes:
        output_type: The output type.
        decision: What was decided.
        reason: Why; an empty text without one.
        edited: Whether the correction differed from the annotation. The correction itself was not
            saved.
    """

    output_type: str
    decision: Decision
    reason: str
    edited: bool


class ReviewDraftData(ResponseModel):
    """The reviewer's own decisions that were not sent.

    Attributes:
        revision: What the next save has to send.
        decisions: Those whose answer is still the one that was decided on.
        outdated_count: How many others there are; which ones and what changed is not told.
    """

    revision: str
    decisions: list[ReviewDecisionData]
    outdated_count: Annotated[int, Field(ge=0)]


class OwnReviewOutputData(ResponseModel):
    """What the reviewer sent for one output type, as it is stored.

    Attributes:
        output_type: The output type.
        decision: What he decided.
        reason: Why; an empty text without one.
        value: His answer; the annotator's when he did not change it.
        bypassed: Whether it is "unable to determine".
        bypass_reason: Why; an empty text when it was not bypassed.
    """

    output_type: str
    decision: Decision
    reason: str
    value: AnswerValue
    bypassed: bool
    bypass_reason: str


class OwnReviewData(ResponseModel):
    """The last review the reviewer's own account sent of the unit.

    Attributes:
        outputs: One entry per output type, in the settings' order.
    """

    outputs: list[OwnReviewOutputData]


class ReviewConflictStepData(ResponseModel):
    """What one person did to an item that was in dispute; without a reason or a value.

    Attributes:
        role: In which part he did it.
        name: The name; ``None`` once the account is deleted.
        deleted_code: The code of a deleted account; exactly one of the two is there.
        at: When.
        decision: What he decided; ``None`` for the annotator.
        is_ruling: Whether this is the ruling on the unit. What a project leader made of an item
            that was left to him is none, and may be the same decision.
    """

    role: Literal["annotator", "reviewer", "arbiter", "project_leader"]
    name: str | None
    deleted_code: str | None
    at: Timestamp
    decision: ConflictDecision | None
    is_ruling: bool


class ReviewConflictData(ResponseModel):
    """One item that was in dispute, and everybody who decided on it.

    Attributes:
        output_type: The output type.
        item: The item alone, in the shape of an answer; ``None`` when the whole output type is
            one item, and for one that only somebody else's review ever had.
        steps: Who did what, by time.
    """

    output_type: str
    item: AnswerValue
    steps: list[ReviewConflictStepData]


class ReviewRemainingData(ResponseModel):
    """How much the reviewer can still review in this stage.

    Attributes:
        count: How many units.
        has_blocked: Whether there are others he has to annotate himself first.
    """

    count: Annotated[int, Field(ge=0)]
    has_blocked: bool


class ReviewFinalResultData(ResponseModel):
    """The final answer to one output type.

    Attributes:
        output_type: The output type.
        value: The answer; ``None`` when it is "unable to determine".
        bypassed: Whether it is.
        bypass_reason: Why; an empty text when it is not, and when a reviewer could not decide.
        excluded: The items that were left out for good, each alone in the shape of an answer.
            ``None`` stands for the whole output type, and for one the caller may not be told of
            because only the reviewer had it.
    """

    output_type: str
    value: AnswerValue
    bypassed: bool
    bypass_reason: str
    excluded: list[AnswerValue]


class ReviewLeftOutData(ResponseModel):
    """A relation that left with an entity it uses.

    Attributes:
        output_type: The output type of the relation.
        relation: The relation alone, in the shape of an answer.
    """

    output_type: str
    relation: AnswerValue


class ReviewUndecidableWithData(ResponseModel):
    """An output type that is "unable to determine" because its entities are.

    Attributes:
        output_type: The output type.
        source: The output type of the entities.
    """

    output_type: str
    source: str


class ReviewFinalCardData(ResponseModel):
    """What the card of a settled unit shows beside the answer.

    Attributes:
        conflicts: The items that were in dispute; none when the first review settled the unit.
        remaining: What the reviewer can still review, worked out for every read.
        results: The final answer, one entry per output type in the settings' order.
        basis: What it rests on, each once; none when nobody had to rule.
        left_out: The relations that left with an entity.
        undecidable_with: The output types that are "unable to determine" because of another.
    """

    conflicts: list[ReviewConflictData]
    remaining: ReviewRemainingData
    results: list[ReviewFinalResultData]
    basis: list[SettledBasis]
    left_out: list[ReviewLeftOutData]
    undecidable_with: list[ReviewUndecidableWithData]


class ReviewWorkspaceUnitContentData(ResponseModel):
    """One unit in full.

    Attributes:
        unit_id: The unit.
        dataset_item_id: The item.
        state: How far the unit is.
        branch: What the reviewer can do with it; the screen goes by nothing else.
        fields: The inputs and references.
        answer: The annotation under review.
        entities: The entities a correction of relations can choose from; none when the task marks
            entities itself, and none when nothing can be decided.
        draft: The reviewer's decisions; ``None`` when nothing can be decided, whether there are
            any or not.
        review_revision: What to send with a review; ``None`` when none can be sent.
        review: What the reviewer's own account sent last, while the unit is in dispute; ``None``
            when somebody else did, whether there is a review or not.
        route: The way a settled unit went; ``None`` for any other unit.
        ruled_as: In which part somebody ruled on the unit, settled or not; ``None`` while nobody
            has.
        final_card: The rest of the card of a settled unit; ``None`` for any other unit.
        arbitration: What is in dispute; ``None`` unless the reviewer can rule on it now.
        ruling: What became of a unit that was ruled on and is still in dispute; ``None`` for any
            other unit.
    """

    unit_id: uuid.UUID
    dataset_item_id: uuid.UUID
    state: ReviewUnitState
    branch: UnitBranch
    fields: list[ItemFieldData]
    answer: ReviewedAnswerData
    entities: list[AnswerMark]
    draft: ReviewDraftData | None
    review_revision: str | None
    review: OwnReviewData | None
    route: ReviewRoute | None
    ruled_as: RuledByRole | None
    final_card: ReviewFinalCardData | None
    arbitration: ArbitrationData | None
    ruling: RulingData | None


class ReviewDecisionRequest(RequestModel):
    """One decision as it is on the screen.

    Attributes:
        output_type: An output type of the frame.
        decision: What was decided.
        reason: Why; an empty text without one. An accepted answer has none.
        edited: Whether the correction differs from the annotation.
        answer_mark: The ``answer_mark`` the output type had when it was decided.
    """

    output_type: str
    decision: Decision
    reason: Annotated[str, Field(max_length=REVIEW_REASON_MAX_LENGTH)]
    edited: Annotated[bool, Field(strict=True)]
    answer_mark: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]

    @model_validator(mode="after")
    def _accepted_without_a_reason(self) -> "ReviewDecisionRequest":
        if self.decision == "accept" and self.reason:
            raise ValueError("an accepted answer has no reason")
        return self


class ReviewDraftRequest(RequestModel):
    """All decisions on a unit, in the place of those saved before.

    Attributes:
        revision: The ``revision`` the unit was read with, or the last save gave.
        decisions: One per output type that is decided; one that was taken back is not there.
    """

    revision: Annotated[str, Field(max_length=REVISION_MAX_LENGTH)]
    decisions: list[ReviewDecisionRequest]


class ReviewDraftSavedData(ResponseModel):
    """What holds after a save.

    Attributes:
        revision: What the next save has to send.
    """

    revision: str
