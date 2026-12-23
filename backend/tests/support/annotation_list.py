"""Shared helpers for the annotation list's tests (spec 04-01, #773)."""

import uuid

__all__ = ["ITEMS", "TASK", "TASKS", "acting_path"]

TASKS = "/api/v1/annotation-tasks"
"""The path of ``listAnnotationTasks``."""

TASK = "annotation-task"
"""The last part of ``getAnnotationTask``'s path."""

ITEMS = "annotation-items"
"""The last part of ``listAnnotationItems``' path."""


def acting_path(task_id: uuid.UUID | str, role: str, part: str) -> str:
    """Return the path of ``part`` of a task for somebody acting as ``role``."""
    return f"/api/v1/tasks/{task_id}/acting-roles/{role}/{part}"
