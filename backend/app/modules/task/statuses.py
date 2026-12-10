"""Task statuses (PRD §共用狀態機; data-table-dictionary §五 ``task.status``).

The five keys a task can be in. ``ck_task_status_allowed`` is built from ``TASK_STATUSES``,
and its text must stay equal to the migration's
(``tests/unit/test_check_constraints_match_migrations.py``), so reordering or adding a
status needs a new migration.
"""

from typing import Literal

__all__ = ["TASK_STATUSES", "TaskStatus"]

TaskStatus = Literal[
    "draft",
    "dry_run_in_progress",
    "waiting_iaa_confirmation",
    "official_run_in_progress",
    "completed",
]
"""A task status: draft, dry run in progress, waiting for IAA confirmation, official run in
progress, completed."""

TASK_STATUSES: tuple[TaskStatus, ...] = (
    "draft",
    "dry_run_in_progress",
    "waiting_iaa_confirmation",
    "official_run_in_progress",
    "completed",
)
"""Task statuses in state-machine order; the allowed values of ``task.status``."""
