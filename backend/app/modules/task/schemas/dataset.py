"""Schemas of a draft task's dataset while its settings are edited (#1200 api-contract.md).

The two reads are explicit allowlists (security-agent-rules S4). ``TaskDatasetData`` is the only
response of the API with the name and size of a source file, and it goes only to a project leader
who may edit the draft. Neither read has a field for a protected column, their number, the
classification, the review, the split or a missing answer, nor says that something was left out
(Hard Rule 6).

The requests are the whole basic info section with what happens to the source files. Which
values fit together is a rule and not a shape, so a value the rules refuse is a ``400``.
"""

from dataclasses import dataclass, field
from typing import Annotated, Literal

from pydantic import Field, StrictBool, StrictInt, StrictStr

from app.core.schemas import RequestModel, ResponseModel
from app.modules.task.schemas.settings import Revision
from app.modules.task.schemas.task_create import (
    FIELD_ROLES_MAX_KEYS,
    ROW_SOURCE_MAX_DEPTH,
    FieldRole,
    RowSourceStep,
    TaskCreateDatasetFile,
    TaskCreateDatasetFileFields,
    TaskThreadFields,
)

__all__ = [
    "SOURCE_FILES_MAX_COUNT",
    "ColumnValueType",
    "TaskDatasetChange",
    "TaskDatasetColumnData",
    "TaskDatasetContentData",
    "TaskDatasetData",
    "TaskDatasetFileData",
    "TaskDatasetForm",
    "TaskDatasetImpactChange",
    "TaskDatasetImpactDraft",
    "TaskDatasetMissingRecordData",
    "TaskDatasetRecordData",
    "TaskDatasetSettings",
    "TaskDatasetThreadColumnData",
    "TaskDatasetThreadFieldData",
    "TaskDatasetThreadShapeData",
    "TaskDatasetUpdateFields",
    "TaskLabelPreviewData",
    "TaskLabelPreviewRecordData",
]

SOURCE_FILES_MAX_COUNT = 10
"""The most source files of a dataset; ``creation_options`` imports the schemas, so the number is
repeated here and compared with its own by a test."""

ColumnValueType = Literal["string", "number", "boolean", "array", "object"]
"""The kinds a value can have; a missing one has none."""

Ordinals = Annotated[list[StrictInt], Field(max_length=SOURCE_FILES_MAX_COUNT)]
Count = Annotated[StrictInt, Field(ge=0)]


class TaskDatasetSettings(RequestModel):
    """The basic info section as it is sent together with a change of the source files.

    Attributes:
        name: The task name as typed.
        categories: The chosen category keys.
        input_type: The chosen input type key.
        output_types: The chosen output type keys, in the task's order.
        field_roles: Each column and what it is used for; ``unused`` ones are neither checked
            nor stored.
        list_title: The column shown as each record's title, or ``None`` for automatic.
        thread_fields: The thread columns, or ``None`` when there is no thread.
        row_source: The path to the records inside every source file.
    """

    name: StrictStr
    categories: list[StrictStr]
    input_type: StrictStr
    output_types: list[StrictStr]
    field_roles: Annotated[dict[str, FieldRole], Field(max_length=FIELD_ROLES_MAX_KEYS)]
    list_title: StrictStr | None
    thread_fields: TaskThreadFields | None
    row_source: Annotated[list[RowSourceStep], Field(max_length=ROW_SOURCE_MAX_DEPTH)]


class TaskDatasetChange(RequestModel):
    """Which source files stay and what is declared for the new ones.

    Attributes:
        kept_sources: The source orders that stay, ascending; empty replaces them all.
        files: One declaration per new source file, in the order of the ``datasetFiles`` parts.
    """

    kept_sources: Ordinals
    files: Annotated[list[TaskCreateDatasetFileFields], Field(max_length=SOURCE_FILES_MAX_COUNT)]


class TaskDatasetUpdateFields(TaskDatasetSettings):
    """The ``payload`` of a save that changes the source files.

    Attributes:
        dataset: The change of the source files.
        acknowledge_resets: Whether the caller confirmed the save; always needed.
    """

    dataset: TaskDatasetChange
    acknowledge_resets: StrictBool


@dataclass(frozen=True)
class TaskDatasetForm:
    """The read multipart request of a change.

    Attributes:
        fields: The validated ``payload``.
        dataset_files: The new source files, in the order they follow the kept ones.
        review_evidence: The supporting documents in the order sent.
    """

    fields: TaskDatasetUpdateFields = field(repr=False)
    dataset_files: tuple[TaskCreateDatasetFile, ...] = ()
    review_evidence: tuple[TaskCreateDatasetFile, ...] = ()


class TaskDatasetImpactChange(RequestModel):
    """Which source files would stay and how much the browser counted in the new ones.

    Attributes:
        kept_sources: The source orders that stay, ascending.
        new_file_count: How many new source files there are.
        new_record_count: How many records they hold.
        new_byte_size: How many bytes they have together.
    """

    kept_sources: Ordinals
    new_file_count: Count
    new_record_count: Count
    new_byte_size: Count


class TaskDatasetImpactDraft(TaskDatasetSettings):
    """The save that is about to be sent, without its files.

    Attributes:
        revision: The ``revision`` last read.
        dataset: The change of the source files.
    """

    revision: Revision
    dataset: TaskDatasetImpactChange


class TaskDatasetFileData(ResponseModel):
    """One imported source file; the only place that tells its name and size.

    Attributes:
        ordinal: Its source order, from 1.
        name: The file name as uploaded.
        byte_size: Its size in bytes.
        item_count: How many records were taken from it; may be 0.
    """

    ordinal: int
    name: Annotated[str, Field(repr=False)]
    byte_size: int
    item_count: int


class TaskDatasetMissingRecordData(ResponseModel):
    """One record without a value in a column.

    Attributes:
        source_ordinal: The source order of its file, from 1.
        row_no: Its position in that file, from 1.
        record_id: Its ``id``, when that column is public and holds a text or a number; at
            most 200 characters.
        is_empty_list: Whether its value is an empty list.
    """

    source_ordinal: int
    row_no: int
    record_id: Annotated[str | None, Field(repr=False)]
    is_empty_list: bool


class TaskDatasetColumnData(ResponseModel):
    """One column that every source file with records has as a public one.

    Attributes:
        name: Its name.
        types: The kinds of value found in all records; several mean mixed, none means that
            every value is missing.
        present_count: How many records have a value in it.
        missing_count: How many do not.
        empty_list_count: How many of those have an empty list, which counts as a value when
            the column is used as output.
        missing_records: The first of those, at most 3.
    """

    name: Annotated[str, Field(repr=False)]
    types: list[ColumnValueType]
    present_count: int
    missing_count: int
    empty_list_count: int
    missing_records: list[TaskDatasetMissingRecordData]


class TaskDatasetRecordData(ResponseModel):
    """The public columns of one record.

    Attributes:
        source_ordinal: The source order of its file, from 1.
        row_no: Its position in that file, from 1.
        content: A JSON object as text, in the file's own writing, so that a number is not
            rewritten; the reader parses it.
    """

    source_ordinal: int
    row_no: int
    content: Annotated[str, Field(repr=False)]


class TaskDatasetThreadFieldData(ResponseModel):
    """What one field inside a list of objects looks like; never a value of it.

    Attributes:
        name: Its name.
        is_text: Every object has a text in it.
        is_turn_id: Every object has a text or a number in it.
        is_scalar: Every object has a text, a number, ``null`` or nothing in it.
        is_filled: At least one object has a value in it.
    """

    name: Annotated[str, Field(repr=False)]
    is_text: bool
    is_turn_id: bool
    is_scalar: bool
    is_filled: bool


class TaskDatasetThreadColumnData(ResponseModel):
    """One column of a record as the detection of a conversation sees it.

    Attributes:
        name: The column.
        fields: The fields of its objects, or ``None`` when it is not a list of objects.
    """

    name: Annotated[str, Field(repr=False)]
    fields: list[TaskDatasetThreadFieldData] | None


class TaskDatasetThreadShapeData(ResponseModel):
    """The public columns with a value in one record, without the values.

    Attributes:
        columns: Those columns.
    """

    columns: list[TaskDatasetThreadColumnData]


class TaskDatasetContentData(ResponseModel):
    """What a project leader needs of the imported files to edit a draft's basic info.

    Attributes:
        version_no: The number of the version the task is bound to, from 1.
        item_count: How many records it has.
        row_source: The stored path to the records inside every source file.
        sources: Its source files in source order.
        columns: The columns every file with records has as public ones, in the first such
            file's order.
        records: The first records of the whole dataset, at most 3.
        thread_shapes: The shape of the first records, at most 20.
    """

    version_no: int
    item_count: int
    row_source: list[str | int]
    sources: list[TaskDatasetFileData]
    columns: list[TaskDatasetColumnData]
    records: list[TaskDatasetRecordData]
    thread_shapes: list[TaskDatasetThreadShapeData]


class TaskDatasetData(ResponseModel):
    """The imported files of a draft task.

    Attributes:
        dataset: Their public part, or ``None`` for a task without a dataset.
    """

    dataset: TaskDatasetContentData | None


class TaskLabelPreviewRecordData(ResponseModel):
    """The first record of a dataset, with the columns the preview shows only.

    Attributes:
        input_columns: The input columns in the source file's order.
        evidence_columns: The evidence columns, likewise.
        content: A JSON object of those columns as text, in the file's own writing.
    """

    input_columns: Annotated[list[str], Field(repr=False)]
    evidence_columns: Annotated[list[str], Field(repr=False)]
    content: Annotated[str, Field(repr=False)]


class TaskLabelPreviewData(ResponseModel):
    """What the preview of a draft task's label settings shows.

    Attributes:
        record: The first record, or ``None`` for a task without a dataset.
    """

    record: TaskLabelPreviewRecordData | None
