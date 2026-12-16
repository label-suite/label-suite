"""Task-detail schemas of the task module (schemas layer; api-contract.md §getTask).

The response is an explicit allowlist (security-agent-rules S4): the task's ID, name,
status and annotation stage, and the caller's own roles and three booleans. Project
leaders and reviewers get the same fields. No creator, member, archive, configuration,
guideline, sampling, isolation or dataset field is part of it, and no answer of any kind
(Hard Rule 6).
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
        can_manage_lifecycle: Whether the caller may move the task to its next stage.
    """

    roles: list[TaskRole]
    can_edit_settings: bool
    can_manage_members: bool
    can_manage_lifecycle: bool


class TaskDetailData(ResponseModel):
    """One task as its detail page's header, tabs and overview read it.

    Attributes:
        id: The task ID.
        name: The task name, at most 100 characters; names may repeat.
        status: The task status.
        annotation_stage: The annotation stage derived from the status; ``None`` for a
            draft.
        viewer: The caller's own roles and permissions in the task.
    """

    id: uuid.UUID
    name: str
    status: TaskStatus
    annotation_stage: AnnotationStage | None
    viewer: TaskViewerData
