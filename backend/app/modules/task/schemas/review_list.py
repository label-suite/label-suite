"""Schemas of a reviewer's annotation list (spec 04-01 §審核員視圖的清單; reviewer-list-rows).

A reviewer has schemas of his own, so that nothing of an answer can get into what an annotator
reads. Everything that says what others answered is in one place, ``ReviewListUnitData.review``,
which is ``None`` as a whole while the reviewer still has to annotate the item himself: a field that
is added to it later cannot be forgotten. Nothing here tells whom a unit belongs to, who reviewed
it, a reason, how many have not submitted yet or anything of the test set (Hard Rule 6).
"""

import uuid
from typing import Annotated, Literal

from pydantic import Field, model_validator

from app.core.schemas import PaginatedResponse, ResponseModel, Timestamp
from app.modules.task.answer_formats import Presentation
from app.modules.task.answer_tones import ScoreTone
from app.modules.task.schemas.review_workspace import ReviewAnnotatorData
from app.modules.task.work_states import ReviewUnitState

__all__ = [
    "ReviewAction",
    "ReviewListContentData",
    "ReviewListCountData",
    "ReviewListDimensionData",
    "ReviewListItemData",
    "ReviewListItemUnitData",
    "ReviewListResultData",
    "ReviewListStatisticsData",
    "ReviewListUnitData",
    "ReviewTotalTimeData",
    "ReviewUnitPageData",
]

ReviewAction = Literal["edit", "arbitrate"]
"""What the reviewer can do with a unit now; both open the same page."""


class ReviewListResultData(ResponseModel):
    """One annotator's answer to one output type, as the list writes it.

    Attributes:
        output_type: The output type.
        lines: One list for each line; its pieces follow each other, and a line breaks between two
            of them first. All together at most 40 characters and then "…". ``None`` without an
            answer, and when it was bypassed.
        bypassed: Whether the annotator could not tell; why is not said.
        tone: How far scores are off the mean; ``None`` for anything else and when bypassed.
    """

    output_type: str
    lines: list[list[str]] | None
    bypassed: bool
    tone: ScoreTone | None


class ReviewListCountData(ResponseModel):
    """How often a label, a type or a relation was given.

    Attributes:
        name: What it is called, at most 40 characters and then "…".
        count: How often.
    """

    name: str
    count: Annotated[int, Field(ge=1)]


class ReviewListDimensionData(ResponseModel):
    """The scores of one dimension; none of the numbers is rounded.

    Attributes:
        name: What the dimension is called; ``None`` when there is only one.
        mean: The mean.
        std: The population standard deviation.
        lower: 1.5 standard deviations below the mean.
        upper: 1.5 standard deviations above it.
    """

    name: str | None
    mean: float
    std: float
    lower: float
    upper: float


class ReviewListStatisticsData(ResponseModel):
    """What everybody who submitted an item answered to one output type.

    Attributes:
        output_type: The output type.
        presentation: The registered form of its answers, which decides how this is written.
        counts: At most ten, the most frequent first; empty for scores and texts.
        has_more: Whether there are others.
        dimensions: One for each dimension somebody scored, in the settings' order.
    """

    output_type: str
    presentation: Presentation
    counts: Annotated[list[ReviewListCountData], Field(max_length=10)]
    has_more: bool
    dimensions: list[ReviewListDimensionData]


class ReviewTotalTimeData(ResponseModel):
    """How long everybody worked on a unit.

    Attributes:
        state: Whether all of it was measured; one part nobody can tell makes it unknown.
        lead_time_ms: The time in milliseconds, exactly when it was measured.
    """

    state: Literal["measured", "unknown"]
    lead_time_ms: Annotated[int, Field(ge=0)] | None

    @model_validator(mode="after")
    def _has_a_time_when_measured(self) -> "ReviewTotalTimeData":
        if (self.state == "measured") != (self.lead_time_ms is not None):
            raise ValueError("a time is there exactly when it was measured")
        return self


class ReviewListContentData(ResponseModel):
    """What a row says of the answers.

    Attributes:
        answers_deferred: Whether the item's answers are too large for a page and have to be asked
            for on their own.
        results: The annotator's answer, by output type in the settings' order; ``None`` exactly
            when deferred.
        statistics: The answers of everybody who submitted the item, the same in each of its rows;
            ``None`` exactly when deferred.
        total_time: How long the unit took; ``None`` when this row does not have it.
    """

    answers_deferred: bool
    results: list[ReviewListResultData] | None
    statistics: list[ReviewListStatisticsData] | None
    total_time: ReviewTotalTimeData | None

    @model_validator(mode="after")
    def _is_whole_or_deferred(self) -> "ReviewListContentData":
        missing = {self.results is None, self.statistics is None}
        if missing != {self.answers_deferred}:
            raise ValueError("answers are there exactly when they are not deferred")
        return self


class ReviewListUnitData(ResponseModel):
    """One review unit of the caller.

    Attributes:
        unit_id: The unit; identifies the row.
        dataset_item_id: The item; its rows stand together and may go on on the next page.
        sample_id: What the item is shown by.
        summary: What it is about, at most 1,000 characters and then "…".
        annotator: Whose work it is.
        state: How far the unit is.
        action: What the caller can do with it, also while he has to annotate the item first.
        submitted_at: When the annotator submitted it for the first time (UTC).
        last_action: The last thing done with the unit that the caller may know; ``None`` without
            any.
        last_activity_at: When that was (UTC); ``None`` exactly when ``last_action`` is.
        review: What the answers are. ``None`` means one thing: the caller has not submitted his
            own annotation of the item yet.
    """

    unit_id: uuid.UUID
    dataset_item_id: uuid.UUID
    sample_id: str
    summary: str
    annotator: ReviewAnnotatorData
    state: ReviewUnitState
    action: ReviewAction
    submitted_at: Timestamp
    last_action: str | None
    last_activity_at: Timestamp | None
    review: ReviewListContentData | None


class ReviewUnitPageData(PaginatedResponse[ReviewListUnitData]):
    """A page of the caller's review units.

    Attributes:
        unit_count: How many units the caller has in the stage, whatever is searched for or
            filtered by; the total counts those that match.
        run_id: The run they are of; ``None`` when the stage has none. Another request may have
            seen the run before, so whoever shows both compares.
    """

    unit_count: Annotated[int, Field(ge=0)]
    run_id: uuid.UUID | None


class ReviewListItemUnitData(ResponseModel):
    """One of the caller's units of an item, with its answer."""

    unit_id: uuid.UUID
    results: list[ReviewListResultData]


class ReviewListItemData(ResponseModel):
    """The answers of one item that were too large for a page.

    Attributes:
        dataset_item_id: The item.
        statistics: The answers of everybody who submitted it.
        units: The caller's units of it, by slot.
    """

    dataset_item_id: uuid.UUID
    statistics: list[ReviewListStatisticsData]
    units: list[ReviewListItemUnitData]
