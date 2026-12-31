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
from app.modules.task.schemas.annotation_answers import AnnotationAnswerData
from app.modules.task.schemas.annotation_list import AnnotationItemStatus
from app.modules.task.schemas.annotation_prefills import AnnotationWorkspacePrefillData
from app.modules.task.schemas.creation_options import FieldKind, PreviewKind, TaskDimensionKeys
from app.modules.task.schemas.listing import OutputTypeOption

__all__ = [
    "AnnotationWorkspaceAnswerRulesData",
    "AnnotationWorkspaceCurrentItemData",
    "AnnotationWorkspaceData",
    "AnnotationWorkspaceItemContentData",
    "AnnotationWorkspaceItemData",
    "AnnotationWorkspaceOutputTypeData",
    "AnnotationWorkspaceSettingData",
    "GuidelineFileData",
    "ItemFieldData",
    "ItemFieldFormat",
    "ItemFieldRole",
    "ItemTurnData",
    "ServedMediaType",
]

ItemFieldRole = Literal["input", "evidence"]
"""What a column shown in a question is used for."""

ItemFieldFormat = Literal["text", "json", "turns", "raw_turns"]
"""How a field is given: a text as it is, JSON to read, a dialogue turn by turn, or the JSON of a
list with objects in it that the task's settings do not say how to read. A reference is never one of
the last two."""

ServedMediaType = Literal[
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "text/markdown",
    "application/octet-stream",
]
"""What an annotator's browser is told a file is; the last one stands for every other type."""


class AnnotationWorkspaceCurrentItemData(ResponseModel):
    """The item to open.

    Attributes:
        dataset_item_id: The item's ID.
        position: Its place among the annotator's own items, from 1.
    """

    dataset_item_id: uuid.UUID
    position: Annotated[int, Field(ge=1)]


class AnnotationWorkspaceSettingData(ResponseModel):
    """One settings field an output type declares.

    Attributes:
        key: The key of its value in ``settings``.
        kind: What the value is; the page reads it by this.
        dimension_keys: For one ``dimension``, the four keys its parts have in ``settings``.
    """

    key: str
    kind: FieldKind
    dimension_keys: TaskDimensionKeys | None


class AnnotationWorkspaceAnswerRulesData(ResponseModel):
    """What the answer to an output type is judged by, as registered for it.

    Each ``*_setting`` is the key of one of ``fields``; no other field of the same kind counts.

    Attributes:
        max_paths: The most labels one answer may have; ``None`` when ``selection_setting`` or
            nothing limits them.
        positions_required: Whether every marked piece of the text needs its place.
        overlap_setting: The switch that lets marked pieces overlap; ``None`` when they never
            may.
        label_setting: The labels, or the types of a relation, to choose from; ``None`` when
            there are none.
        length_setting: The most characters of a text; ``None`` when there is no limit.
        selection_setting: The most labels one answer may have, 0 for any number; ``None``
            when no setting limits them.
    """

    max_paths: Annotated[int, Field(ge=1)] | None
    positions_required: bool
    overlap_setting: str | None
    label_setting: str | None
    length_setting: str | None
    selection_setting: str | None


class AnnotationWorkspaceOutputTypeData(OutputTypeOption):
    """One output type with what is needed to answer it.

    Attributes:
        preview: The interaction; the page picks a control by it and by nothing else.
        shows_preview_title: Whether its name is shown above it.
        renders_input: Whether it shows the question itself.
        renders_evidence: Whether it shows the reference itself.
        entity_source: The output type its entities can come from, or ``None``.
        allows_bypass: Whether it can be answered with "unable to determine".
        fields: Its declared settings fields, without the one behind ``allows_bypass``.
        settings: The frozen values by the keys of ``fields``; an optional one may be missing.
        answer_rules: What an answer is judged by.
    """

    preview: PreviewKind
    shows_preview_title: bool
    renders_input: bool
    renders_evidence: bool
    entity_source: str | None
    allows_bypass: bool
    fields: list[AnnotationWorkspaceSettingData]
    settings: dict[str, object]
    answer_rules: AnnotationWorkspaceAnswerRulesData


class GuidelineFileData(ResponseModel):
    """One file of the instructions for annotators.

    Attributes:
        index: Its place in the group, from 0; it is opened by that.
        file_name: The original file name, only to be shown.
        media_type: What it is served as; decides how it is shown. The last one stands for a
            type that cannot be shown.
    """

    index: Annotated[int, Field(ge=0)]
    file_name: str
    media_type: ServedMediaType


class AnnotationWorkspaceData(ResponseModel):
    """The frame of the workspace: the annotator's own part of one stage.

    Attributes:
        task_name: The task name.
        output_types: The output types frozen for the stage, in the task's order; empty when the
            task's settings are incomplete, whatever is missing.
        item_names: The names of a pair's two inputs, an empty one for the column's own name;
            no entry when the input is no pair.
        item_count: How many items the annotator has.
        submitted_count: How many of them are submitted.
        guideline_text: The instructions for annotators frozen for the run, as plain text; empty
            when there are none and when the annotator has no item.
        current_item: The item asked for when it is the annotator's own, else their first one;
            ``None`` without any item.
        guideline_id: Which version the instructions are; sent back when a file is opened or the
            reading is confirmed. ``None`` when the annotator has no item.
        guideline_files: The files that belong to the instructions, in upload order.
        guideline_confirmation_required: Whether the annotator has to confirm having read this
            version before starting; nothing says why not.
        cycle_no: The publication cycle of the run all of this is about, from 1; ``None`` when the
            stage has none. With the stage and ``round_no`` it tells the runs of a task apart.
        round_no: The dry run's round in that cycle, from 1; ``None`` for the official run.
    """

    task_name: str
    output_types: list[AnnotationWorkspaceOutputTypeData]
    item_names: list[str]
    item_count: Annotated[int, Field(ge=0)]
    submitted_count: Annotated[int, Field(ge=0)]
    guideline_text: str
    current_item: AnnotationWorkspaceCurrentItemData | None
    guideline_id: uuid.UUID | None
    guideline_files: list[GuidelineFileData]
    guideline_confirmation_required: bool
    cycle_no: Annotated[int, Field(ge=1)] | None
    round_no: Annotated[int, Field(ge=1)] | None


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


class ItemTurnData(ResponseModel):
    """One turn of a dialogue. Its place in the list, from 1, is what an answer calls it.

    Attributes:
        text: The whole text; empty when it has none.
        speaker: Who speaks, or ``None`` when nobody is named.
        number: The number to show; its place when the data has none. Two turns may have the
            same one.
        reply_to: The number of the other turn it answers, or ``None``.
    """

    text: str
    speaker: str | None
    number: str
    reply_to: str | None


class ItemFieldData(ResponseModel):
    """One field of a question.

    Attributes:
        name: The column of the dataset.
        role: Whether it is the input or a reference.
        format: How it is given.
        text: The whole value to show as plain text; empty without a value and for ``turns``.
        turns: For ``turns``, every turn in the order of the data, or an empty list when none
            of them has a text; else ``None``.
    """

    name: str
    role: ItemFieldRole
    format: ItemFieldFormat
    text: str
    turns: list[ItemTurnData] | None


class AnnotationWorkspaceItemContentData(ResponseModel):
    """One question in full.

    Attributes:
        dataset_item_id: The item's ID.
        fields: The inputs and references, the same ones in the same order for every item of
            the run.
        prefills: What the answers start with, one entry per output type that is prefilled, in
            the task's order: the same output types for every item of the run. One without a
            prefill is just not there.
        answer: The annotator's own answer so far. Once it has any ``outputs``, they are what
            to go on with and no prefill is.
        cycle_no: The publication cycle of the run the item was read from, from 1.
        round_no: The dry run's round in that cycle, from 1; ``None`` for the official run.
    """

    dataset_item_id: uuid.UUID
    fields: list[ItemFieldData]
    prefills: list[AnnotationWorkspacePrefillData]
    answer: AnnotationAnswerData
    cycle_no: Annotated[int, Field(ge=1)]
    round_no: Annotated[int, Field(ge=1)] | None
