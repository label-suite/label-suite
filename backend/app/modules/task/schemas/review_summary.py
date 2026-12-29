"""Schemas of what a reviewer reads of a whole task (spec 04-01 §審核員的任務摘要).

The numbers are those of a whole run, so they have schemas of their own that nothing an annotator
reads can use. Each answer names the run it is about, because another request may have seen the one
before. Nothing here tells whom a unit belongs to, how much anybody did, who has not submitted yet,
that there is a draft or anything of the test set (Hard Rule 6).
"""

import uuid
from typing import Annotated, Literal

from pydantic import Field, model_validator

from app.core.schemas import PaginatedResponse, ResponseModel
from app.modules.task.schemas.review_submission import ReviewActionableData
from app.modules.task.work_states import RunType

__all__ = [
    "ReviewQuickEntryData",
    "ReviewSummaryAgreementData",
    "ReviewSummaryData",
    "UnsubmittedItemData",
    "UnsubmittedItemPageData",
]

Count = Annotated[int, Field(ge=0)]


class ReviewSummaryAgreementData(ResponseModel):
    """How far the annotators agree, in the one form it is written in.

    Attributes:
        kind: ``value`` for a task with one output type, ``passed`` for one with several, and
            ``unavailable`` while there is nothing to tell.
        value: The value, not rounded; there exactly when it is a ``value``.
        met_count: How many output types reach their threshold; there exactly when ``passed``.
        threshold_count: How many have one; there exactly when ``passed``.
    """

    kind: Literal["value", "passed", "unavailable"]
    value: float | None
    met_count: Count | None
    threshold_count: Count | None

    @model_validator(mode="after")
    def _has_what_its_kind_needs(self) -> "ReviewSummaryAgreementData":
        counted = {self.met_count is not None, self.threshold_count is not None}
        if (self.value is not None) != (self.kind == "value") or counted != {self.kind == "passed"}:
            raise ValueError("an agreement has exactly the numbers of its kind")
        return self


class ReviewSummaryData(ResponseModel):
    """How far the reviews of one stage are, whoever does them.

    Attributes:
        run_type: The stage.
        cycle_no: The dry run's cycle, the next one while the task is a draft again; ``None`` for
            the official run.
        round_no: The latest round of that cycle, 1 before there is any; ``None`` likewise.
        run_id: The run of the stage; ``None`` without one, and then every number is 0.
        item_count: All items of the run.
        unit_count: All review units.
        pending_count: Those nobody has reviewed yet.
        disputed_count: Those in dispute.
        coverage_rate: Which part is not pending any more, in percent to one decimal place; never
            100 while something is pending.
        is_completed: Whether everything is submitted and finalized.
        unsubmitted_item_count: The items nobody has submitted yet, without those that were
            excluded as a whole.
        agreement: ``None`` when no output type of the task is measured.
    """

    run_type: RunType
    cycle_no: int | None
    round_no: int | None
    run_id: uuid.UUID | None
    item_count: Count
    unit_count: Count
    pending_count: Count
    disputed_count: Count
    coverage_rate: Annotated[float, Field(ge=0, le=100)]
    is_completed: bool
    unsubmitted_item_count: Count
    agreement: ReviewSummaryAgreementData | None

    @model_validator(mode="after")
    def _is_empty_without_a_run(self) -> "ReviewSummaryData":
        numbers = (
            self.item_count,
            self.unit_count,
            self.pending_count,
            self.disputed_count,
            self.coverage_rate,
            self.is_completed,
            self.unsubmitted_item_count,
        )
        if self.run_id is None and any(numbers):
            raise ValueError("a stage without a run has no numbers")
        return self


class UnsubmittedItemData(ResponseModel):
    """One item nobody has submitted yet.

    Attributes:
        dataset_item_id: The item.
        sample_id: What the list shows it by.
    """

    dataset_item_id: uuid.UUID
    sample_id: str


class UnsubmittedItemPageData(PaginatedResponse[UnsubmittedItemData]):
    """A page of the items nobody has submitted yet, in the list's order.

    Attributes:
        run_id: The run they are of; ``None`` when the stage has none.
    """

    run_id: uuid.UUID | None


class ReviewQuickEntryData(ResponseModel):
    """Where a reviewer goes on when he does not choose a unit himself.

    Attributes:
        reviewer_id: His own membership in the task; the address of a unit names it.
        actionable: What he can still review and the first of it.
    """

    reviewer_id: uuid.UUID
    actionable: ReviewActionableData
