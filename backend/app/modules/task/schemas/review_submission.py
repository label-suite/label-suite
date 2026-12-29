"""Schemas of sending a review (spec 04-02 §送出審核與定稿; annotation-review-submission).

The first review of a unit and a change of one's own are the same request. It has the whole answer
that is on the screen, changed or not, and never says whether it was changed: the platform compares
itself. The result has the state of the unit and where the reviewer can go on, and nothing else:
not how many items are in dispute nor whether a round ended. ``test_review_schemas.py`` holds the
list of the fields.
"""

import uuid
from typing import Annotated, Literal

from pydantic import AwareDatetime, Field

from app.core.schemas import RequestModel, ResponseModel
from app.modules.task.answer_revision import REVISION_MAX_LENGTH
from app.modules.task.decision_payload import Decision
from app.modules.task.schemas.annotation_answers import STARTED_AT_MIN, AnswerValue
from app.modules.task.schemas.review_workspace import (
    REVIEW_REASON_MAX_LENGTH,
    ReviewRemainingData,
)

__all__ = [
    "ReviewActionableData",
    "ReviewNextUnitData",
    "ReviewSubmissionData",
    "ReviewSubmissionRequest",
    "ReviewedOutputRequest",
]


class ReviewedOutputRequest(RequestModel):
    """The decision on one output type and the answer that is on the screen with it.

    Attributes:
        output_type: An output type of the frame.
        decision: What was decided; ``null`` when nothing was, which cannot be sent.
        reason: Why; an empty text without one. That of an accepted answer is not kept.
        value: The answer as it is now; ``null`` when it was bypassed or is empty.
        bypassed: Whether the answer is "unable to determine".
        bypass_reason: Why; an empty text when it was not bypassed.
    """

    output_type: str
    decision: Decision | None
    reason: Annotated[str, Field(max_length=REVIEW_REASON_MAX_LENGTH)]
    value: AnswerValue
    bypassed: Annotated[bool, Field(strict=True)]
    bypass_reason: str


class ReviewSubmissionRequest(RequestModel):
    """A whole review as it is on the screen.

    Attributes:
        answer_revision: The ``answer.revision`` of the answer the decisions were made on.
        review_revision: The ``review_revision`` the unit was read with.
        started_at: When the unit was opened, by the platform's clock.
        lead_time_ms: How long the page was visible since then; ``null`` when it was not
            measured. A number that cannot be right counts as not measured.
        outputs: One entry per output type of the frame, in any order.
    """

    answer_revision: Annotated[str, Field(max_length=REVISION_MAX_LENGTH)]
    review_revision: Annotated[str, Field(max_length=REVISION_MAX_LENGTH)]
    started_at: Annotated[AwareDatetime, Field(ge=STARTED_AT_MIN, strict=True)]
    lead_time_ms: Annotated[int, Field(strict=True)] | None
    outputs: list[ReviewedOutputRequest]


class ReviewNextUnitData(ResponseModel):
    """The unit to go on with, as the address names it.

    Attributes:
        unit_id: The unit.
        dataset_item_id: The item.
        annotator_id: The membership of the annotator whose work it is.
    """

    unit_id: uuid.UUID
    dataset_item_id: uuid.UUID
    annotator_id: uuid.UUID


class ReviewActionableData(ReviewRemainingData):
    """What the reviewer can still review in this stage.

    Attributes:
        next: The first of these units in the list's order, which may stand before the one that
            was sent; ``None`` exactly when ``count`` is 0.
    """

    next: ReviewNextUnitData | None


class ReviewSubmissionData(ResponseModel):
    """What holds after a review was sent; the same when it was sent already.

    Attributes:
        state: How far the unit is now.
        actionable: Where the reviewer can go on.
    """

    state: Literal["finalized", "disputed"]
    actionable: ReviewActionableData
