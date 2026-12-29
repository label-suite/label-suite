"""Task-detail schemas of the task module (schemas layer; api-contract.md §getTask).

The response is an explicit allowlist (security-agent-rules S4): the task's ID, name,
status, annotation stage, current round number and item total, and the caller's own roles and
five booleans. Project leaders and reviewers get the same fields. No creator, member,
archive, configuration, guideline, sampling or isolation field is part of it, nothing else of
the dataset, and no answer of any kind (Hard Rule 6).
"""

import uuid

from app.core.permissions import TaskRole
from app.core.schemas import ResponseModel
from app.modules.task.statuses import AnnotationStage, TaskStatus

__all__ = ["TaskDetailData", "TaskViewerData"]


class TaskViewerData(ResponseModel):
    """What the caller may do in the task; it describes the caller only.

    Attributes:
        roles: The caller's effective task roles, in matrix column order (project leader,
            reviewer, annotator), without repeats; never empty.
        can_edit_settings: Whether the caller may edit the task's settings.
        can_manage_members: Whether the caller may manage the task's members and roles.
        can_manage_lifecycle: Whether the caller leads the task, so may move it to its next
            stage; whether that is possible now is part of the task's overview.
        can_view_dataset: Whether the caller may read the imported dataset while editing the
            task, whatever its status; each read decides again.
        can_replace_dataset: Whether the caller may change the source files, likewise.
    """

    roles: list[TaskRole]
    can_edit_settings: bool
    can_manage_members: bool
    can_manage_lifecycle: bool
    can_view_dataset: bool
    can_replace_dataset: bool


class TaskDetailData(ResponseModel):
    """One task as its detail page's header, tabs and overview read it.

    Attributes:
        id: The task ID.
        name: The task name, at most 100 characters; names may repeat.
        status: The task status.
        annotation_stage: The annotation stage derived from the status; ``None`` for a
            draft.
        current_round_no: The latest dry-run round of the current publication cycle, or
            ``None`` when there is none.
        total_item_count: How many records the task's dataset has, or ``None`` without one;
            never the count declared when the task was created.
        viewer: The caller's own roles and permissions in the task.
    """

    id: uuid.UUID
    name: str
    status: TaskStatus
    annotation_stage: AnnotationStage | None
    current_round_no: int | None
    total_item_count: int | None
    viewer: TaskViewerData
