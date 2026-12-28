"""Task-creation schemas of the task module (schemas layer; api-contract.md §createTask).

``TaskCreateFields`` is the JSON of the ``payload`` form part: the results of the four
New Task steps, camelCase only, with every undeclared field refused. It holds no dataset
record, only column names, their roles, the declared record count and, when source files are
sent as well, ``dataset``: how each file's columns are classified and its review.
The checks of its values against the creation options are rules, not schema
(``task_create_rules.py``), so a value the rules refuse is a ``400``, not a ``422``.
``TaskCreateAttachment`` and ``TaskCreateForm`` are what the router hands to the service;
``TaskCreatedData`` is the whole response: the task ID and the platform's record count.
None of the types that hold a file name, a column name or a review prints them.
"""

import uuid
from dataclasses import dataclass, field
from typing import Annotated, Any, BinaryIO, Literal

from pydantic import Field, StrictBool, StrictInt, StrictStr

from app.core.schemas import RequestModel, ResponseModel

__all__ = [
    "ATTACHMENT_GROUPS",
    "DATASET_FILES",
    "FIELD_ROLES_MAX_KEYS",
    "REVIEW_EVIDENCE",
    "ROW_SOURCE_MAX_DEPTH",
    "AttachmentGroup",
    "FieldRole",
    "ReviewOutcome",
    "TaskCreateAttachment",
    "TaskCreateDataset",
    "TaskCreateDatasetFile",
    "TaskCreateDatasetFileFields",
    "TaskCreateFields",
    "TaskCreateForm",
    "TaskCreatedData",
    "TaskDatasetClassification",
    "TaskDatasetReview",
    "TaskThreadFields",
]

AttachmentGroup = Literal["annotatorAttachments", "reviewerAttachments"]
"""The two attachment groups, named as their multipart form parts."""

ATTACHMENT_GROUPS: tuple[AttachmentGroup, ...] = ("annotatorAttachments", "reviewerAttachments")
"""The attachment groups in the order problems are reported."""

DATASET_FILES = "datasetFiles"
"""The form part of the source files; its order is the source order."""

REVIEW_EVIDENCE = "reviewEvidence"
"""The form part of the reviews' supporting documents."""

ReviewOutcome = Literal[
    "no_sensitive_content", "sensitive_fields_protected", "deidentified_before_upload"
]
"""What the creator states about personal data in one source file."""

FieldRole = Literal["unused", "evidence", "input", "output"]
"""What a dataset column is used for."""

FIELD_ROLES_MAX_KEYS = 1_000
"""The most columns ``fieldRoles`` may name."""

ROW_SOURCE_MAX_DEPTH = 3
"""The most steps of the path to the records inside a dataset."""

RowSourceStep = StrictStr | Annotated[StrictInt, Field(ge=0)]


class TaskThreadFields(RequestModel):
    """Which columns make a conversation thread; each value is a column name.

    Attributes:
        column: The column holding the thread.
        text: The column holding each turn's text.
        speaker: The speaker column, or ``None``.
        turn_id: The turn ID column, or ``None``.
        reply_to: The column a turn replies through, or ``None``.
    """

    column: StrictStr
    text: StrictStr
    speaker: StrictStr | None
    turn_id: StrictStr | None
    reply_to: StrictStr | None


class TaskDatasetClassification(RequestModel):
    """Every first-level column of one source file, in exactly one of four lists.

    Lists and not an object keyed by column: a repeated key of an object would vanish while
    the JSON is read.

    Attributes:
        public: Columns anyone in the task may see.
        answer: Ground-truth answers.
        split: The column that declares the data split; at most one.
        other: Personal or other protected data.
    """

    public: Annotated[list[StrictStr], Field(repr=False)]
    answer: Annotated[list[StrictStr], Field(repr=False)]
    split: Annotated[list[StrictStr], Field(repr=False)]
    other: Annotated[list[StrictStr], Field(repr=False)]


class TaskDatasetReview(RequestModel):
    """The personal data review of one source file.

    Attributes:
        outcome: What the creator states.
        basis: The reasons; 1 to 500 characters without the white space around them.
        evidence_index: Which ``reviewEvidence`` file supports it, or ``None``.
    """

    outcome: Annotated[ReviewOutcome, Field(repr=False)]
    basis: Annotated[StrictStr, Field(repr=False)]
    evidence_index: StrictInt | None


class TaskCreateDatasetFileFields(RequestModel):
    """What is declared for one source file.

    Attributes:
        classification: The kind of every column.
        review: The personal data review.
    """

    classification: TaskDatasetClassification
    review: TaskDatasetReview


class TaskCreateDataset(RequestModel):
    """The declarations of the source files, in the order of the ``datasetFiles`` parts.

    Attributes:
        files: One entry per source file.
    """

    files: list[TaskCreateDatasetFileFields]


class TaskCreateFields(RequestModel):
    """The New Task steps as one request.

    Attributes:
        name: The task name as typed.
        categories: The chosen category keys.
        input_type: The chosen input type key.
        output_types: The chosen output type keys, in the task's order.
        config: The whole label configuration (``input_type``, ``item_names``,
            ``outputs``), keys in snake_case.
        field_roles: Each dataset column and what it is used for.
        list_title: The column shown as each record's title, or ``None`` for automatic.
        thread_fields: The thread columns, or ``None`` when there is no thread.
        row_source: The path to the records inside the dataset file.
        dataset_record_count: How many records the browser counted; neither checked nor
            used, because the platform counts them.
        sampling_value: Records sampled per round.
        isolation_enabled: Whether data isolation is on.
        annotator_guideline_text: The annotators' guideline text; may be empty.
        reviewer_guideline_text: The reviewers' guideline text; may be empty.
        force_guideline: Whether the guideline is shown before annotating starts.
        dataset: The declarations of the source files. A new creation without them is
            refused; they may be left out only so that a creation made before they were
            needed is recognised when it is sent again.
    """

    name: StrictStr
    categories: list[StrictStr]
    input_type: StrictStr
    output_types: list[StrictStr]
    config: dict[str, Any]
    field_roles: Annotated[dict[str, FieldRole], Field(max_length=FIELD_ROLES_MAX_KEYS)]
    list_title: StrictStr | None
    thread_fields: TaskThreadFields | None
    row_source: Annotated[list[RowSourceStep], Field(max_length=ROW_SOURCE_MAX_DEPTH)]
    dataset_record_count: StrictInt
    sampling_value: StrictInt
    isolation_enabled: StrictBool
    annotator_guideline_text: StrictStr
    reviewer_guideline_text: StrictStr
    force_guideline: StrictBool
    dataset: TaskCreateDataset | None = None


@dataclass(frozen=True)
class TaskCreateAttachment:
    """One attachment as the router hands it to the service; never a Starlette object.

    Attributes:
        group: The attachment group it was sent in.
        index: Its place in that group, from 0.
        filename: The original file name; metadata only and never echoed in an error.
        stream: The spooled file, at position 0; the router closes it.
        byte_size: How many bytes it has.
        sha256: The hex SHA-256 of its bytes, computed while it was read.
    """

    group: AttachmentGroup
    index: int
    filename: str = field(repr=False)
    stream: BinaryIO = field(repr=False)
    byte_size: int
    sha256: str = field(repr=False)


@dataclass(frozen=True)
class TaskCreateDatasetFile:
    """One source file or supporting document as the router hands it to the service.

    Attributes:
        index: Its place in its form part, from 0.
        filename: The original file name; never echoed in an error.
        stream: The spooled file, at position 0; the router closes it.
        byte_size: How many bytes it has.
        sha256: The hex SHA-256 of its bytes. A source file's must not leave the process:
            whoever has it can try out answers.
    """

    index: int
    filename: str = field(repr=False)
    stream: BinaryIO = field(repr=False)
    byte_size: int
    sha256: str = field(repr=False)


@dataclass(frozen=True)
class TaskCreateForm:
    """The read multipart request.

    Attributes:
        fields: The validated ``payload``.
        attachments: The annotator attachments, then the reviewer attachments, each in
            the order sent.
        dataset_files: The source files in source order.
        review_evidence: The supporting documents in the order sent.
    """

    fields: TaskCreateFields = field(repr=False)
    attachments: tuple[TaskCreateAttachment, ...]
    dataset_files: tuple[TaskCreateDatasetFile, ...] = ()
    review_evidence: tuple[TaskCreateDatasetFile, ...] = ()


class TaskCreatedData(ResponseModel):
    """The created task, or on a replay the task the first send created.

    Attributes:
        task_id: The task ID.
        dataset_record_count: How many records the platform counted; ``None`` only on a
            replay of a task that has no dataset.
    """

    task_id: uuid.UUID
    dataset_record_count: int | None
