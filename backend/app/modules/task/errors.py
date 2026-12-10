"""Errors of the task module that map to an error envelope (error-codes.mdx §task).

Neither message names the task, its identifier or the caller's role. The task list shows
its own notice for each code and never the ``message`` (clarification D29).
"""

from app.core.errors import AppError

__all__ = ["TaskDeleteForbiddenError", "TaskNotDraftError"]


class TaskDeleteForbiddenError(AppError):
    """``403``: the caller holds a role in the task but is not its project leader."""

    status_code = 403
    code = "TASK_DELETE_FORBIDDEN"
    message_key = "task.delete_forbidden"


class TaskNotDraftError(AppError):
    """``409``: the caller may delete the task, but it is no longer a draft."""

    status_code = 409
    code = "TASK_NOT_DRAFT"
    message_key = "task.not_draft"
