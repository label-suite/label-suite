"""Task statuses and annotation stages (PRD §共用狀態機; data-table-dictionary §五 ``task.status``).

The five keys a task can be in. ``ck_task_status_allowed`` is built from ``TASK_STATUSES``,
and its text must stay equal to the migration's
(``tests/unit/test_check_constraints_match_migrations.py``), so reordering or adding a
status needs a new migration.

The annotation stage is derived from the status while ``task_run`` does not exist: a draft
has no stage, the two dry-run statuses are ``dry_run`` and the two official statuses are
``official_run``. ``stage_of`` is the one place that rule lives. The names below equal spec
03-01 Q31 word for word; they are only used to match list keywords and never go into a
response (the frontend shows its own language files, checked against these by a test).
"""

from collections.abc import Mapping
from typing import Literal

__all__ = [
    "ANNOTATION_STAGES",
    "TASK_STATUSES",
    "AnnotationStage",
    "TaskStatus",
    "as_task_status",
    "no_list_yet_name",
    "stage_name",
    "stage_of",
    "status_name",
    "statuses_in_stage",
]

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

AnnotationStage = Literal["dry_run", "official_run"]
"""An annotation stage: dry run or official run. A draft has none ("no list yet")."""

ANNOTATION_STAGES: tuple[AnnotationStage, ...] = ("dry_run", "official_run")
"""Annotation stages in order."""

_STAGE_OF: Mapping[TaskStatus, AnnotationStage | None] = {
    "draft": None,
    "dry_run_in_progress": "dry_run",
    "waiting_iaa_confirmation": "dry_run",
    "official_run_in_progress": "official_run",
    "completed": "official_run",
}

_STATUS_NAMES: Mapping[TaskStatus, Mapping[str, str]] = {
    "draft": {"zh-TW": "草稿", "en": "Draft"},
    "dry_run_in_progress": {"zh-TW": "試標中", "en": "Dry Run in Progress"},
    "waiting_iaa_confirmation": {"zh-TW": "等待 IAA 確認", "en": "Awaiting IAA Confirmation"},
    "official_run_in_progress": {"zh-TW": "正式標記中", "en": "Official Run in Progress"},
    "completed": {"zh-TW": "已完成", "en": "Completed"},
}

_STAGE_NAMES: Mapping[AnnotationStage, Mapping[str, str]] = {
    "dry_run": {"zh-TW": "試標", "en": "Dry Run"},
    "official_run": {"zh-TW": "正式標記", "en": "Official Run"},
}

_NO_LIST_YET_NAMES: Mapping[str, str] = {"zh-TW": "未建立清單", "en": "No List Yet"}


def as_task_status(stored: str) -> TaskStatus:
    """Return a stored ``task.status`` value as a ``TaskStatus``.

    The task list and the task detail both read statuses through this one conversion.

    Args:
        stored: The value read from ``task.status``.

    Returns:
        The same value, typed as a ``TaskStatus``.

    Raises:
        ValueError: ``stored`` is not a task status; ``ck_task_status_allowed`` forbids
            that, so it means the database and this module disagree.
    """
    for status in TASK_STATUSES:
        if status == stored:
            return status
    raise ValueError("task.status holds a value that is not a task status")


def stage_of(status: TaskStatus) -> AnnotationStage | None:
    """Return the annotation stage of a task in ``status``; ``None`` for a draft."""
    return _STAGE_OF[status]


def statuses_in_stage(stage: AnnotationStage) -> frozenset[TaskStatus]:
    """Return the statuses whose stage is ``stage``."""
    return frozenset(status for status, of in _STAGE_OF.items() if of == stage)


def status_name(status: TaskStatus, locale: str) -> str:
    """Return the name of ``status`` in ``locale``.

    Raises:
        KeyError: ``locale`` is not a supported locale.
    """
    return _STATUS_NAMES[status][locale]


def stage_name(stage: AnnotationStage | None, locale: str) -> str:
    """Return the name of ``stage`` in ``locale``; ``None`` is "no list yet".

    Raises:
        KeyError: ``locale`` is not a supported locale.
    """
    return no_list_yet_name(locale) if stage is None else _STAGE_NAMES[stage][locale]


def no_list_yet_name(locale: str) -> str:
    """Return what a draft shows in the stage column, in ``locale``.

    Raises:
        KeyError: ``locale`` is not a supported locale.
    """
    return _NO_LIST_YET_NAMES[locale]
