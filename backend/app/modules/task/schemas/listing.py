"""Task-list schemas of the task module (schemas layer; api-contract.md).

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
    "DEFAULT_TASK_LIST_SORT",
    "MAX_TASK_LIST_LIMIT",
    "OutputTypeOption",
    "TaskListAccessData",
    "TaskListItem",
    "TaskListKeyword",
    "TaskListQuery",
    "TaskListSort",
    "TaskOutputTypeCatalogData",
]

MAX_TASK_LIST_LIMIT = 100
"""The largest page of the task list; one batch read of task roles covers it."""

TaskListKeyword = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
"""The list keyword: 0 to 200 characters once surrounding whitespace is removed."""

TaskListSort = Literal["task_name.asc", "task_name.desc", "updated_at.asc", "updated_at.desc"]
"""What the list can be ordered by: one column and its direction."""

DEFAULT_TASK_LIST_SORT: TaskListSort = "updated_at.desc"
"""The order when none is asked for: the newest update first."""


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
        sort: The column to order by and its direction.
    """

    keyword: str | None
    output_type: str | None
    annotation_stage: AnnotationStage | None
    status: TaskStatus | None
    limit: int
    offset: int
    sort: TaskListSort = DEFAULT_TASK_LIST_SORT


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
