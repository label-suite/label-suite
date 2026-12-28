"""Schemas of the annotation list (spec 04-01; api-contract.md of annotation-list-shell).

These are what an annotator can reach, so every field is listed on purpose and
``test_annotation_list_schemas.py`` holds the same list: a new field stops there first. Nothing
here says that something was left out, how many items the stage has, who else works on it, or
anything that tells the test set (Hard Rule 6). A number that cannot be told yet is ``None``,
never 0.
"""

import uuid
from typing import Annotated, Literal

from pydantic import Field

from app.core.schemas import ResponseModel, Timestamp
from app.modules.task.schemas.listing import OutputTypeOption
from app.modules.task.work_states import RunType

__all__ = [
    "MAX_ANNOTATION_PAGE",
    "ActingRole",
    "AnnotationItemData",
    "AnnotationItemStatus",
    "AnnotationTaskData",
    "AnnotationTaskOptionData",
    "AnnotationWorkStatsData",
]

MAX_ANNOTATION_PAGE = 100
"""The longest page of the lists here."""

ActingRole = Literal["annotator", "reviewer"]
"""The task roles somebody can work on the annotations as."""

AnnotationItemStatus = Literal["submitted", "saved", "pending"]
"""What an annotator has done with an item: submitted it, saved a draft, or nothing yet."""


class AnnotationWorkStatsData(ResponseModel):
    """How far one annotator is with their own items of one stage.

    Attributes:
        completion_rate: Submitted items in percent, to one decimal place; at most 99.9 while
            anything is left.
        submitted_today: Items submitted since 00:00 today in Taipei.
        average_minutes_per_item: Minutes per item, or ``None`` while it is not known.
        all_submitted: Whether every item is submitted.
    """

    completion_rate: Annotated[float, Field(ge=0, le=100)]
    submitted_today: Annotated[int, Field(ge=0)]
    average_minutes_per_item: float | None
    all_submitted: bool


class AnnotationTaskOptionData(ResponseModel):
    """A task the caller can work on in one role; the task and the role identify it.

    Attributes:
        task_id: The task ID.
        task_name: The task name.
        acting_role: The role to work in.
        run_type: The stage the task is in now; a draft counts as a dry run.
        output_types: The output types that were published last, in the task's order.
        work_stats: The annotator's own progress in that stage; ``None`` without any item and
            for a reviewer.
    """

    task_id: uuid.UUID
    task_name: str
    acting_role: ActingRole
    run_type: RunType
    output_types: list[OutputTypeOption]
    work_stats: AnnotationWorkStatsData | None


class AnnotationTaskData(ResponseModel):
    """A task as one role sees it in one stage.

    Attributes:
        task_id: The task ID.
        task_name: The task name.
        acting_role: The role of the request.
        run_type: The stage of the request.
        output_types: The output types that were published last, in the task's order.
        cycle_no: The dry run's cycle, the next one for a task that is a draft again; ``None``
            for the official run.
        round_no: The latest dry-run round of that cycle, 1 before there is one; ``None`` for
            the official run.
        item_count: How many items the annotator has; ``None`` for a reviewer.
        work_stats: The annotator's own progress; ``None`` without any item and for a reviewer.
        resume_dataset_item_id: The item an annotator goes on with; ``None`` without any item
            and for a reviewer.
    """

    task_id: uuid.UUID
    task_name: str
    acting_role: ActingRole
    run_type: RunType
    output_types: list[OutputTypeOption]
    cycle_no: int | None
    round_no: int | None
    item_count: int | None
    work_stats: AnnotationWorkStatsData | None
    resume_dataset_item_id: uuid.UUID | None


class AnnotationItemData(ResponseModel):
    """One of the annotator's own items.

    Attributes:
        dataset_item_id: The item's ID; identifies the row.
        sample_id: The text the item is shown by; one kind for the whole list.
        status: What the annotator has done with it.
        submitted_at: When it was submitted (UTC); ``None`` unless it was.
        summary: The text it is summed up by, plain text of at most 1,000 characters, then "…";
            the ``sample_id`` when nothing of it gives a text. Which column it is from is not said.
        last_action: The last thing the caller did with it, ``draft_saved`` or ``submitted`` for
            an annotator. A text, because a reviewer's list will have others; ``None`` without any.
        last_activity_at: When that was (UTC); ``None`` exactly when ``last_action`` is.
    """

    dataset_item_id: uuid.UUID
    sample_id: str
    status: AnnotationItemStatus
    submitted_at: Timestamp | None
    summary: str
    last_action: str | None
    last_activity_at: Timestamp | None
