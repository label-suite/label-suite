"""Task-creation schemas of the task module (schemas layer; api-contract.md §createTask).

``TaskCreateFields`` is the JSON of the ``payload`` form part: the results of the four
New Task steps, camelCase only, with every undeclared field refused. It holds no dataset
record, only column names, their roles and the declared record count (clarification Q1).
The checks of its values against the creation options are rules, not schema
(``task_create_rules.py``), so a value the rules refuse is a ``400``, not a ``422``.
``TaskCreateAttachment`` and ``TaskCreateForm`` are what the router hands to the service;
``TaskCreatedData`` is the whole response: only the task ID.
"""

import uuid
from dataclasses import dataclass
from typing import Annotated, Any, BinaryIO, Literal

from pydantic import Field, StrictBool, StrictInt, StrictStr

from app.core.schemas import RequestModel, ResponseModel

__all__ = [
    "ATTACHMENT_GROUPS",
    "FIELD_ROLES_MAX_KEYS",
    "ROW_SOURCE_MAX_DEPTH",
    "AttachmentGroup",
    "FieldRole",
    "TaskCreateAttachment",
    "TaskCreateFields",
    "TaskCreateForm",
    "TaskCreatedData",
    "TaskThreadFields",
]

AttachmentGroup = Literal["annotatorAttachments", "reviewerAttachments"]
"""The two attachment groups, named as their multipart form parts."""

ATTACHMENT_GROUPS: tuple[AttachmentGroup, ...] = ("annotatorAttachments", "reviewerAttachments")
"""The attachment groups in the order problems are reported."""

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


class TaskCreateFields(RequestModel):
    """The four New Task steps as one request; every field is required.

    Attributes:
        name: The task name as typed.
        categories: The chosen category keys.
        input_type: The chosen input type key.
        output_types: The chosen output type keys, in the task's order.
        config: The whole step-two configuration (``input_type``, ``item_names``,
            ``outputs``), keys in snake_case.
        field_roles: Each dataset column and what it is used for.
        list_title: The column shown as each record's title, or ``None`` for automatic.
        thread_fields: The thread columns, or ``None`` when there is no thread.
        row_source: The path to the records inside the dataset file.
        dataset_record_count: How many records the browser counted.
        sampling_value: Records sampled per round.
        isolation_enabled: Whether data isolation is on.
        annotator_guideline_text: The annotators' guideline text; may be empty.
        reviewer_guideline_text: The reviewers' guideline text; may be empty.
        force_guideline: Whether the guideline is shown before annotating starts.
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
    filename: str
    stream: BinaryIO
    byte_size: int
    sha256: str


@dataclass(frozen=True)
class TaskCreateForm:
    """The read multipart request.

    Attributes:
        fields: The validated ``payload``.
        attachments: The annotator attachments, then the reviewer attachments, each in
            the order sent.
    """

    fields: TaskCreateFields
    attachments: tuple[TaskCreateAttachment, ...]


class TaskCreatedData(ResponseModel):
    """The created task, or on a replay the task the first send created.

    Attributes:
        task_id: The task ID.
    """

    task_id: uuid.UUID
