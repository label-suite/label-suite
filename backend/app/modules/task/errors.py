"""Errors of the task module that map to an error envelope (error-codes.mdx §task).

No message names the task, its identifier, the caller's role, a submitted value or a file
name. The task list and the New Task page show their own text for each code and never the
``message`` (clarification D29; api-contract §createTask 錯誤).
"""

from app.core.errors import AppError

__all__ = [
    "TaskCreateAccountMismatchError",
    "TaskCreateConflictError",
    "TaskCreateInvalidError",
    "TaskCreateRequestTooLargeError",
    "TaskDeleteForbiddenError",
    "TaskNotDraftError",
    "TaskSettingsConflictError",
    "TaskSettingsInvalidError",
    "TaskSettingsRequestTooLargeError",
    "TaskSettingsResetUnconfirmedError",
]


class TaskDeleteForbiddenError(AppError):
    """``403``: the caller holds a role in the task but is not its project leader."""

    status_code = 403
    code = "TASK_DELETE_FORBIDDEN"
    message_key = "task.delete_forbidden"


class TaskNotDraftError(AppError):
    """``409``: the caller may change the task, but it is no longer a draft.

    Deleting a task and every write of the task settings answer with it.
    """

    status_code = 409
    code = "TASK_NOT_DRAFT"
    message_key = "task.not_draft"


class TaskCreateInvalidError(AppError):
    """``400``: a new create request breaks a rule; ``errors`` names each path and code."""

    status_code = 400
    code = "TASK_CREATE_INVALID"
    message_key = "task.create_invalid"


class TaskCreateConflictError(AppError):
    """``409``: the same account sent the same ``Idempotency-Key`` with other content.

    It never carries the task the first send created.
    """

    status_code = 409
    code = "TASK_CREATE_CONFLICT"
    message_key = "task.create_conflict"


class TaskCreateRequestTooLargeError(AppError):
    """``413``: the create request is over its total size; reading stopped there."""

    status_code = 413
    code = "TASK_CREATE_REQUEST_TOO_LARGE"
    message_key = "task.create_request_too_large"


class TaskCreateAccountMismatchError(AppError):
    """``403``: ``X-Expected-Account-Id`` is not the signed-in account (clarification Q6)."""

    status_code = 403
    code = "TASK_CREATE_ACCOUNT_MISMATCH"
    message_key = "task.create_account_mismatch"


class TaskSettingsInvalidError(AppError):
    """``400``: the task settings sent break a rule; ``errors`` names each path and code."""

    status_code = 400
    code = "TASK_SETTINGS_INVALID"
    message_key = "task.settings_invalid"


class TaskSettingsConflictError(AppError):
    """``409``: the ``revision`` sent is not the task's current one (or is malformed)."""

    status_code = 409
    code = "TASK_SETTINGS_CONFLICT"
    message_key = "task.settings_conflict"


class TaskSettingsResetUnconfirmedError(AppError):
    """``409``: saving would reset other settings and ``acknowledgeResets`` was not true."""

    status_code = 409
    code = "TASK_SETTINGS_RESET_UNCONFIRMED"
    message_key = "task.settings_reset_unconfirmed"


class TaskSettingsRequestTooLargeError(AppError):
    """``413``: the task-settings body is over its limit; reading stopped there."""

    status_code = 413
    code = "TASK_SETTINGS_REQUEST_TOO_LARGE"
    message_key = "task.settings_request_too_large"
