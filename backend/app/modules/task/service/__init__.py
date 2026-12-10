"""Business logic of the task module (service layer).

A package rather than one file so each file stays within the 400-line limit (B11);
import-linter still treats ``app.modules.task.service`` as one layer. Callers import from
here, not from the submodules.
"""

from app.modules.task.service.memberships import MAX_TASK_IDS, TaskRoleReader

__all__ = ["MAX_TASK_IDS", "TaskRoleReader"]
