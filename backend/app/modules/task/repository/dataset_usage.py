"""Who uses dataset versions: the tasks that are bound to one and the cycles that froze one.

Only queries: the dataset module puts them into its own (ADR-003 D12, #1295).
"""

from typing import Any

from sqlalchemy import Select, select

from app.modules.task.models import Task, TaskRunCycle

__all__ = ["dataset_usage"]


def dataset_usage() -> tuple[Select[*tuple[Any, ...]], Select[*tuple[Any, ...]]]:
    """Return who is bound to a version, and which versions a run ever used.

    Returns:
        ``dataset_version_id`` and ``task_id`` of every task that has a dataset, archived ones
        too; and the ``dataset_version_id`` of every cycle, open or closed.
    """
    bound = select(Task.dataset_version_id, Task.id.label("task_id")).where(
        Task.dataset_version_id.is_not(None)
    )
    return bound, select(TaskRunCycle.dataset_version_id)
