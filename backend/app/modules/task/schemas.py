"""Request and response schemas of the task module (schemas layer; api-contract.md).

Every response lists its fields explicitly (security-agent-rules S4); nothing returns an
ORM object. ``TaskListItem`` holds the eight fields of one task-list row, the same for
every role: no creator, member, archive or configuration detail beyond the output types,
and no answer of any kind (Hard Rule 6). The list's query parameters are declared one by
one on the route, so an undeclared one is ignored (api-agent-rules A2); the shapes they
share and ``TaskListQuery``, the service's input, live here.
"""

import uuid
from dataclasses import dataclass
from typing import Annotated, Literal

from pydantic import StringConstraints

from app.core.schemas import ResponseModel, Timestamp
from app.modules.task.statuses import AnnotationStage, TaskStatus

__all__ = [
    "MAX_TASK_LIST_LIMIT",
    "FieldKind",
    "PreviewKind",
    "OutputTypeOption",
    "TaskAutoInputGuess",
    "TaskCategoryOption",
    "TaskCreationLimits",
    "TaskCreationOptionsData",
    "TaskCreationOutputType",
    "TaskInputTypeOption",
    "TaskListAccessData",
    "TaskListItem",
    "TaskListKeyword",
    "TaskListQuery",
    "TaskOutputTypeCatalogData",
]

MAX_TASK_LIST_LIMIT = 100
"""The largest page of the task list; one batch read of task roles covers it."""

FieldKind = Literal[
    "label_list",
    "label_tree",
    "tag_list",
    "choice",
    "boolean",
    "number",
    "text",
    "dimension",
    "dimension_list",
]
"""The closed set of settings-field kinds; each kind has its own editor, value and checks."""

PreviewKind = Literal[
    "span_tagging",
    "entity_spans",
    "relation_triples",
    "single_choice",
    "tree_choice",
    "slider",
    "slider_list",
    "free_text",
]
"""The closed set of preview interactions; the frontend picks a preview component by it."""

TaskListKeyword = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
"""The list keyword: 0 to 200 characters once surrounding whitespace is removed."""


@dataclass(frozen=True)
class TaskListQuery:
    """The task-list conditions the router hands to the service; ``None`` means "any".

    Attributes:
        keyword: The trimmed keyword; ``None`` or empty for none.
        output_type: One output-type key of the catalog.
        annotation_stage: One annotation stage.
        status: One task status.
        limit: The page size, 1 to ``MAX_TASK_LIST_LIMIT``.
        offset: How many matches to skip.
    """

    keyword: str | None
    output_type: str | None
    annotation_stage: AnnotationStage | None
    status: TaskStatus | None
    limit: int
    offset: int


class OutputTypeOption(ResponseModel):
    """One output type of the platform's output-type catalog, named in one language.

    Attributes:
        key: The stable key, lower-case letters and underscores only.
        name: The display name in the request's language.
        group: The tag colour group; colour is only a hint, the tag also has text.
    """

    key: str
    name: str
    group: str


class TaskListItem(ResponseModel):
    """One row of the task list, as every role sees it.

    Attributes:
        id: The task ID.
        name: The task name, at most 100 characters; names may repeat.
        output_types: The output-type keys, in the task configuration's order.
        annotation_stage: The annotation stage; ``None`` for a draft.
        status: The task status.
        updated_at: When the task last changed (UTC).
        can_delete: Whether the caller may move this draft task to the archive.
        can_view_detail: Whether the caller may open the task's details.
    """

    id: uuid.UUID
    name: str
    output_types: list[str]
    annotation_stage: AnnotationStage | None
    status: TaskStatus
    updated_at: Timestamp
    can_delete: bool
    can_view_detail: bool


class TaskListAccessData(ResponseModel):
    """The caller's own ``task.create`` cell, which decides whether New Task is shown.

    Nothing else about the matrix is part of it: no other cell, role or matrix version.

    Attributes:
        can_create_task: Whether the caller's system role has ``task.create`` on.
    """

    can_create_task: bool


class TaskOutputTypeCatalogData(ResponseModel):
    """The platform's output-type catalog in the request's language; no task data.

    Attributes:
        output_types: Every output type, in catalog order.
    """

    output_types: list[OutputTypeOption]


class TaskCreationOutputType(ResponseModel):
    """One output type offered under a New Task category, named in one language.

    It carries no tag ``group``: that belongs to the task list, not to the categories.

    Attributes:
        key: The output-type catalog key.
        name: The catalog name of the key in the request's language.
    """

    key: str
    name: str


class TaskCategoryOption(ResponseModel):
    """One New Task category and the output types under it, in configuration order.

    Attributes:
        key: The stable key, lower-case letters and underscores only.
        name: The name in the request's language.
        selection: ``single`` when one of its output types may be chosen, ``multiple``
            when any number may.
        output_types: Its output types; each output type sits in exactly one category.
    """

    key: str
    name: str
    selection: Literal["single", "multiple"]
    output_types: list[TaskCreationOutputType]


class TaskInputTypeOption(ResponseModel):
    """One input type of a new task.

    Attributes:
        key: The stable key, the task configuration's ``input_type``.
        name: The name in the request's language.
        input_field_count: How many input fields it takes exactly; positive.
    """

    key: str
    name: str
    input_field_count: int


class TaskAutoInputGuess(ResponseModel):
    """The rule for guessing input fields from column names; nothing else is guessed.

    Attributes:
        cues: Lower-case words; a column whose name contains one, ignoring case, matches.
        limit_without_input_type: How many input fields are guessed before an input type
            is chosen; afterwards the input type's ``input_field_count`` is the limit.
    """

    cues: list[str]
    limit_without_input_type: int


class TaskCreationLimits(ResponseModel):
    """The three limits of the first New Task step.

    Attributes:
        task_name_max_length: The most characters a task name may have.
        dataset_file_max_bytes: The largest dataset file, in bytes.
        dataset_min_records: The fewest records the merged dataset may have.
    """

    task_name_max_length: int
    dataset_file_max_bytes: int
    dataset_min_records: int


class TaskCreationOptionsData(ResponseModel):
    """What the New Task page offers, from the platform's configuration only.

    No user, task, dataset or permission-matrix content is part of it.

    Attributes:
        categories: The categories, in configuration order.
        input_types: The input types, in configuration order.
        auto_input_guess: The rule for guessing input fields.
        limits: The three limits.
    """

    categories: list[TaskCategoryOption]
    input_types: list[TaskInputTypeOption]
    auto_input_guess: TaskAutoInputGuess
    limits: TaskCreationLimits
