"""Schemas of the annotation workspace (spec 04-02; change annotation-workspace-open).

These are what an annotator can reach, so every field is listed on purpose and
``test_annotation_workspace_schemas.py`` holds the same list: a new field stops there first.
Nothing here says that something was left out, why another item was opened, how many items the
stage has, who else works on it or anything that tells the test set (Hard Rule 6).
"""

import uuid
from typing import Annotated, Literal

from pydantic import Field

from app.core.schemas import ResponseModel
from app.modules.task.schemas.annotation_list import AnnotationItemStatus
from app.modules.task.schemas.listing import OutputTypeOption

__all__ = [
    "AnnotationWorkspaceCurrentItemData",
    "AnnotationWorkspaceData",
    "AnnotationWorkspaceItemContentData",
    "AnnotationWorkspaceItemData",
    "ItemFieldData",
    "ItemFieldFormat",
    "ItemFieldRole",
]

ItemFieldRole = Literal["input", "evidence"]
"""What a column shown in a question is used for."""

ItemFieldFormat = Literal["text", "json"]
"""How the text of a field is written: as it is, or as JSON to read."""


class AnnotationWorkspaceCurrentItemData(ResponseModel):
    """The item to open.

    Attributes:
        dataset_item_id: The item's ID.
        position: Its place among the annotator's own items, from 1.
    """

    dataset_item_id: uuid.UUID
    position: Annotated[int, Field(ge=1)]


class AnnotationWorkspaceData(ResponseModel):
    """The frame of the workspace: the annotator's own part of one stage.

    Attributes:
        task_name: The task name.
        output_types: The output types frozen for the stage, in the task's order; empty when the
            task's settings are incomplete.
        item_count: How many items the annotator has.
        submitted_count: How many of them are submitted.
        guideline_text: The instructions for annotators frozen for the run, as plain text; empty
            when there are none and when the annotator has no item.
        current_item: The item asked for when it is the annotator's own, else their first one;
            ``None`` without any item.
    """

    task_name: str
    output_types: list[OutputTypeOption]
    item_count: Annotated[int, Field(ge=0)]
    submitted_count: Annotated[int, Field(ge=0)]
    guideline_text: str
    current_item: AnnotationWorkspaceCurrentItemData | None


class AnnotationWorkspaceItemData(ResponseModel):
    """One of the annotator's own items in the left column.

    Attributes:
        dataset_item_id: The item's ID; identifies the row.
        position: Its place among the annotator's own items, from 1.
        status: What the annotator has done with it.
        summary: What it is about, at most 1,000 characters and then "…"; ``None`` when there is
            no text to show.
        turn_count: How many turns the thread has the summary comes from, else ``None``.
        speaker_count: How many people speak in that thread, else ``None``.
    """

    dataset_item_id: uuid.UUID
    position: Annotated[int, Field(ge=1)]
    status: AnnotationItemStatus
    summary: str | None
    turn_count: int | None
    speaker_count: int | None


class ItemFieldData(ResponseModel):
    """One field of a question.

    Attributes:
        name: The column of the dataset.
        role: Whether it is the input or a reference.
        format: ``json`` for a list or an object, else ``text``.
        text: The whole value to show as plain text; empty without a value.
    """

    name: str
    role: ItemFieldRole
    format: ItemFieldFormat
    text: str


class AnnotationWorkspaceItemContentData(ResponseModel):
    """One question in full.

    Attributes:
        dataset_item_id: The item's ID.
        fields: The inputs and references, the same ones in the same order for every item of
            the run.
    """

    dataset_item_id: uuid.UUID
    fields: list[ItemFieldData]
