"""ORM model of a task (``task``), all six batches of columns (data-table-dictionary §五).

The first batch is the nine columns that the task list, deleting a draft task and
task-scoped authorization need; the second batch is the four that task creation writes
(the current guideline version, the sampling count, data isolation and the forced
guideline); the third batch is the two that the sampling settings and the reset marks of
the task settings tab need (the minimum annotator count and the reset setting keys); the
fourth batch is the target agreement thresholds; the fifth batch is the current publication
cycle, which publishing writes; the sixth batch is the dataset version the task is bound to.
"""

import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Uuid,
    false,
    text,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.modules.task.statuses import TASK_STATUSES

__all__ = ["Task"]

MIN_ANNOTATORS_FLOOR = 1
"""Smallest allowed ``min_annotators``, of a task and of a published list."""

DEFAULT_MIN_ANNOTATORS = 2
"""``min_annotators`` of a new task: with one annotator no agreement can be computed."""


class Task(Base):
    """A task: its current settings, version pointers and archive state (``task``).

    The task and its first configuration and guideline versions are written in one
    transaction: ``(id, current_config_version_id)`` and ``(id,
    current_guideline_version_id)`` are composite foreign keys to ``(task_id, id)`` of the
    two version tables, checked on commit (``DEFERRABLE INITIALLY DEFERRED``), so each
    current version always exists and belongs to this task. They are declared with
    ``use_alter`` because the tables refer to each other. No relationship ties the models,
    so the unit of work does not order their inserts: a writer flushes the task before
    adding the versions, whose ``task_id`` is checked at once. Archiving is reversible and
    both archive columns are set or cleared together. The upper bound of
    ``sampling_value`` (below the dataset's record count) is checked by the application;
    the database only knows it is at least 1. ``reset_setting_keys`` lists the settings an
    impact confirmation reset that the project leader has not saved again since.
    ``target_agreement_overrides`` maps an output-type key to a target threshold; its range
    from 0 to 1 is checked by the application, not by a CHECK.
    ``current_run_cycle_id`` is a deferred foreign key on the cycle alone, so the database
    checks that the cycle exists but not that it belongs to this task: the writer keeps that
    true, and a reader compares the cycle's task as well.
    ``dataset_version_id`` is bound when the task is created with a dataset; its unique index
    gives a version to one task at most. That the version is sealed is checked by the writer.
    Its foreign key is declared with ``use_alter`` although nothing refers back: business
    modules do not import each other, so a process may load the task models without the
    dataset models, and ``use_alter`` keeps the key out of the table sorting of a flush,
    which would otherwise fail to find ``dataset_version``.
    """

    __tablename__ = "task"
    __table_args__ = (
        # Built from TASK_STATUSES; the text must stay equal to the migration's literal
        # (tests/unit/test_check_constraints_match_migrations.py).
        CheckConstraint(
            "status IN (" + ", ".join(f"'{status}'" for status in TASK_STATUSES) + ")",
            name="status_allowed",
        ),
        CheckConstraint("length(name) <= 100", name="name_length"),
        CheckConstraint(
            "(archived_at IS NULL AND archived_by_user_id IS NULL)"
            " OR (archived_at IS NOT NULL AND archived_by_user_id IS NOT NULL)",
            name="archived_pair",
        ),
        ForeignKeyConstraint(
            ["id", "current_config_version_id"],
            ["task_config_version.task_id", "task_config_version.id"],
            use_alter=True,
            deferrable=True,
            initially="DEFERRED",
        ),
        ForeignKeyConstraint(
            ["id", "current_guideline_version_id"],
            ["task_guideline_version.task_id", "task_guideline_version.id"],
            use_alter=True,
            deferrable=True,
            initially="DEFERRED",
        ),
        CheckConstraint("sampling_value >= 1", name="sampling_value_positive"),
        # The text must stay equal to NEW_MINIMUM of revision b7e2c94d1a60
        # (tests/unit/test_check_constraints_match_migrations.py).
        CheckConstraint(f"min_annotators >= {MIN_ANNOTATORS_FLOOR}", name="min_annotators_minimum"),
        Index("ix_task_updated_at_id", "updated_at", "id"),
        Index("uq_task_dataset_version_id", "dataset_version_id", unique=True),
        {"comment": "Tasks; holds only the current settings and version pointers."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Task identifier; never edited."
    )
    created_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that created the task; never changes.",
    )
    current_config_version_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        comment=(
            "Current configuration version; with id, a deferred foreign key to a version "
            "of this same task."
        ),
    )
    current_guideline_version_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        comment=(
            "Current guideline version; with id, a deferred foreign key to a version of this "
            "same task."
        ),
    )
    current_run_cycle_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("task_run_cycle.id", use_alter=True, deferrable=True, initially="DEFERRED"),
        comment=(
            "Current publication cycle, a deferred foreign key; NULL before the first "
            "publication and after going back to draft, and the last cycle once completed."
        ),
    )
    dataset_version_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("dataset_version.id", ondelete="RESTRICT", use_alter=True),
        comment=(
            "Sealed dataset version the task is bound to, at most one task per version; "
            "NULL for a task created without a dataset."
        ),
    )
    sampling_value: Mapped[int] = mapped_column(
        Integer,
        comment="Records sampled per round; at least 1 and below the dataset's record count.",
    )
    min_annotators: Mapped[int] = mapped_column(
        Integer,
        default=DEFAULT_MIN_ANNOTATORS,
        server_default=text(str(DEFAULT_MIN_ANNOTATORS)),
        comment="Fewest annotators per record; at least 1, and 2 for every task at first.",
    )
    reset_setting_keys: Mapped[list[str]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        default=list,
        server_default=text("'[]'"),
        comment=(
            "Setting keys reset by an impact confirmation and not saved again since; "
            "an empty list means none."
        ),
    )
    target_agreement_overrides: Mapped[dict[str, float]] = mapped_column(
        JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql"),
        default=dict,
        server_default=text("'{}'"),
        comment=(
            "Target agreement thresholds the project owner filled in, as an object that "
            "maps an output-type key to a number from 0 to 1; a missing key means none."
        ),
    )
    isolation_enabled: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        server_default=true(),
        comment="Whether data isolation is on; on by default.",
    )
    force_guideline: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default=false(),
        comment=(
            "Whether the guideline is shown before annotating starts; a display policy, "
            "so changing it makes no new guideline version."
        ),
    )
    name: Mapped[str] = mapped_column(
        String(100), comment="Task name, at most 100 characters; may repeat across tasks."
    )
    status: Mapped[str] = mapped_column(
        String(32), comment="Task status key; changed only by the task state machine."
    )
    archived_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the task was archived (UTC); NULL while not archived."
    )
    archived_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that archived the task; set and cleared together with archived_at.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the task was created (UTC)."
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        default=utc_now,
        onupdate=utc_now,
        comment="When the task was last changed (UTC); the list sorts by it.",
    )
