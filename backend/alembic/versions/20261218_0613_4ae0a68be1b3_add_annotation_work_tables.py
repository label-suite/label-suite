"""add annotation work tables

Creates the nine annotation work tables of the ``task`` module (data-table-dictionary §六,
§七; submission-tables system-design §資料模型異動): the publication and run chain
``task_run_cycle``, ``task_trial_round``, ``task_sample_snapshot``, ``task_run`` and
``task_run_item``; the annotation slots ``task_annotation_assignment``; the scoring jobs
``submission``; and ``annotation_record`` and ``annotation_history_event``. Tables are
created parents first, each with its indexes.

The revision only runs ``CREATE TABLE`` and ``CREATE INDEX``: no existing table is
changed or rebuilt and no row is written, on either tier, so it runs with rows anywhere
else. ``task_run_cycle.dataset_version_id`` and ``task_run_item.dataset_item_id`` are
``NOT NULL`` without a foreign key; the dataset tables' migration adds those. The three
JSON columns are JSONB on PostgreSQL and JSON text on SQLite, both storing Python ``None``
as SQL ``NULL``.

Every constraint and index carries the explicit name the models give it, written with
``op.f`` so the naming convention leaves it as is; the convention would name several of
them alike (system-design §約束命名). Every CHECK condition is a module-level constant so
``tests/unit/test_check_constraints_match_migrations.py`` can compare it with the model,
whose conditions are built from ``app/modules/task/work_states.py``; the partial index
predicates are constants too. Timestamp columns use ``sa.DateTime(timezone=True)``, the
DDL that the models' ``UtcDateTime`` renders, so this file does not depend on application
code.

Downgrade drops the nine tables children first, which also drops their indexes; it does
not fail when they hold rows.

Data loss: none on upgrade. Downgrade loses every publication cycle, round, selection
snapshot, run, run item, annotation slot, scoring job, annotation record and history
event.

Revision ID: 4ae0a68be1b3
Revises: 5fc62f3609c4
Create Date: 2026-12-18 06:13:59.722770
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "4ae0a68be1b3"
down_revision: str | Sequence[str] | None = "5fc62f3609c4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TASK_RUN_CYCLE_CLOSE_REASON_ALLOWED = (
    "close_reason IS NULL OR close_reason IN ('rejected', 'completed')"
)
"""Condition of ``ck_task_run_cycle_close_reason_allowed``."""

TASK_RUN_CYCLE_CLOSED_PAIR = (
    "(closed_at IS NULL AND close_reason IS NULL) OR (closed_at IS NOT NULL AND close_reason IS "
    "NOT NULL)"
)
"""Condition of ``ck_task_run_cycle_closed_pair``."""

TASK_RUN_CYCLE_CYCLE_NO_POSITIVE = "cycle_no >= 1"
"""Condition of ``ck_task_run_cycle_cycle_no_positive``."""

TASK_TRIAL_ROUND_IAA_STATUS_ALLOWED = "iaa_computation_status IN ('pending', 'done', 'failed')"
"""Condition of ``ck_task_trial_round_iaa_status_allowed``."""

TASK_TRIAL_ROUND_GUIDELINE_CHANGE_REQUIRED = (
    "round_no = 1 OR guideline_change_summary IS NOT NULL OR no_change_reason IS NOT NULL"
)
"""Condition of ``ck_task_trial_round_guideline_change_required``."""

TASK_TRIAL_ROUND_PRIOR_FINDINGS_REQUIRED = "round_no = 1 OR prior_round_findings IS NOT NULL"
"""Condition of ``ck_task_trial_round_prior_findings_required``."""

TASK_TRIAL_ROUND_ROUND_NO_POSITIVE = "round_no >= 1"
"""Condition of ``ck_task_trial_round_round_no_positive``."""

TASK_TRIAL_ROUND_SAMPLING_VALUE_POSITIVE = "sampling_value >= 1"
"""Condition of ``ck_task_trial_round_sampling_value_positive``."""

TASK_SAMPLE_SNAPSHOT_MIN_ANNOTATORS_MINIMUM = "min_annotators >= 2"
"""Condition of ``ck_task_sample_snapshot_min_annotators_minimum``."""

TASK_SAMPLE_SNAPSHOT_REQUESTED_SAMPLING_VALUE_POSITIVE = (
    "requested_sampling_value IS NULL OR requested_sampling_value >= 1"
)
"""Condition of ``ck_task_sample_snapshot_requested_sampling_value_positive``."""

TASK_RUN_OFFICIAL_WITHOUT_ROUND = "run_type <> 'official_run' OR trial_round_id IS NULL"
"""Condition of ``ck_task_run_official_without_round``."""

TASK_RUN_RUN_TYPE_ALLOWED = "run_type IN ('dry_run', 'official_run')"
"""Condition of ``ck_task_run_run_type_allowed``."""

TASK_RUN_ITEM_COUNT_POSITIVE = "item_count >= 1"
"""Condition of ``ck_task_run_item_count_positive``."""

TASK_RUN_ITEM_LIST_POSITION_POSITIVE = "list_position >= 1"
"""Condition of ``ck_task_run_item_list_position_positive``."""

TASK_ANNOTATION_ASSIGNMENT_SLOT_NO_POSITIVE = "slot_no >= 1"
"""Condition of ``ck_task_annotation_assignment_slot_no_positive``."""

SUBMISSION_FAILED_HAS_CODE = "status <> 'failed' OR failure_code IS NOT NULL"
"""Condition of ``ck_submission_failed_has_code``."""

SUBMISSION_STATUS_ALLOWED = "status IN ('pending', 'running', 'done', 'failed')"
"""Condition of ``ck_submission_status_allowed``."""

SUBMISSION_FINISHED_HAS_TIME = "status NOT IN ('done', 'failed') OR finished_at IS NOT NULL"
"""Condition of ``ck_submission_finished_has_time``."""

ANNOTATION_RECORD_ABANDONED_HAS_TIME = "status <> 'abandoned' OR abandoned_at IS NOT NULL"
"""Condition of ``ck_annotation_record_abandoned_has_time``."""

ANNOTATION_RECORD_SUBMITTED_HAS_TIME = "status <> 'submitted' OR submitted_at IS NOT NULL"
"""Condition of ``ck_annotation_record_submitted_has_time``."""

ANNOTATION_RECORD_STATUS_ALLOWED = "status IN ('saved', 'submitted', 'abandoned')"
"""Condition of ``ck_annotation_record_status_allowed``."""

ANNOTATION_RECORD_VERSION_POSITIVE = "version >= 1"
"""Condition of ``ck_annotation_record_version_positive``."""

ANNOTATION_HISTORY_EVENT_ACTION_ALLOWED = (
    "action IN ('draft_saved', 'submitted', 'modified', 'accepted', 'bypassed', 'adjudicated', "
    "'exception_resolved', 'excluded')"
)
"""Condition of ``ck_annotation_history_event_action_allowed``."""

ANNOTATION_HISTORY_EVENT_SNAPSHOT_FOR_ANSWER_CHANGES = (
    "action NOT IN ('submitted', 'modified', 'adjudicated') OR result_snapshot IS NOT NULL"
)
"""Condition of ``ck_annotation_history_event_snapshot_for_answer_changes``."""

ANNOTATION_HISTORY_EVENT_ONE_SOURCE_AT_MOST = (
    "(CASE WHEN annotation_record_id IS NULL THEN 0 ELSE 1 END) + (CASE WHEN review_revision_id IS "
    "NULL THEN 0 ELSE 1 END) + (CASE WHEN arbitration_vote_id IS NULL THEN 0 ELSE 1 END) + (CASE "
    "WHEN exception_resolution_id IS NULL THEN 0 ELSE 1 END) <= 1"
)
"""Condition of ``ck_annotation_history_event_one_source_at_most``."""

ANNOTATION_HISTORY_EVENT_LEAD_TIME_PAIR = (
    "(started_at IS NULL AND lead_time_ms IS NULL) OR (started_at IS NOT NULL AND lead_time_ms IS "
    "NOT NULL)"
)
"""Condition of ``ck_annotation_history_event_lead_time_pair``."""

ANNOTATION_HISTORY_EVENT_EVENT_NO_POSITIVE = "event_no >= 1"
"""Condition of ``ck_annotation_history_event_event_no_positive``."""

ANNOTATION_HISTORY_EVENT_LEAD_TIME_NONNEGATIVE = "lead_time_ms IS NULL OR lead_time_ms >= 0"
"""Condition of ``ck_annotation_history_event_lead_time_nonnegative``."""

OPEN_CYCLE = "closed_at IS NULL"
"""Predicate of ``ix_task_run_cycle_task_id_open``."""

OFFICIAL_RUN = "run_type = 'official_run'"
"""Predicate of the two official-run partial unique indexes on ``task_run``."""

NOT_ABANDONED = "status <> 'abandoned'"
"""Predicate of ``ix_annotation_record_run_assignment_not_abandoned``."""


def _json() -> sa.types.TypeEngine[Any]:
    return sa.JSON(none_as_null=True).with_variant(
        postgresql.JSONB(none_as_null=True), "postgresql"
    )


def _create_task_run_cycle() -> None:
    op.create_table(
        "task_run_cycle",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Publication cycle identifier."),
        sa.Column("task_id", sa.Uuid(), nullable=False, comment="Task the cycle belongs to."),
        sa.Column(
            "cycle_no",
            sa.Integer(),
            nullable=False,
            comment="Cycle number within the task; starts at 1.",
        ),
        sa.Column(
            "dataset_version_id",
            sa.Uuid(),
            nullable=False,
            comment=(
                "Frozen dataset version the cycle publishes; no foreign key until the dataset "
                "tables land."
            ),
        ),
        sa.Column(
            "config_version_id",
            sa.Uuid(),
            nullable=False,
            comment="Configuration version frozen for the cycle; a version of the same task.",
        ),
        sa.Column(
            "selection_seed",
            sa.String(),
            nullable=False,
            comment="Random seed of the item selection, so it can be replayed.",
        ),
        sa.Column(
            "selection_algorithm_version",
            sa.String(),
            nullable=False,
            comment="Version of the item selection algorithm, so it can be replayed.",
        ),
        sa.Column(
            "opened_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the cycle was opened (UTC).",
        ),
        sa.Column(
            "closed_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the cycle was closed (UTC); NULL while it is open.",
        ),
        sa.Column(
            "close_reason",
            sa.String(length=16),
            nullable=True,
            comment="Why the cycle closed: rejected (back to draft) or completed; NULL while open.",
        ),
        sa.Column(
            "rejection_reason",
            sa.Text(),
            server_default=sa.text("''"),
            nullable=False,
            comment="Optional reason given when the task went back to draft; empty when none.",
        ),
        sa.CheckConstraint(
            TASK_RUN_CYCLE_CLOSE_REASON_ALLOWED, name=op.f("ck_task_run_cycle_close_reason_allowed")
        ),
        sa.CheckConstraint(TASK_RUN_CYCLE_CLOSED_PAIR, name=op.f("ck_task_run_cycle_closed_pair")),
        sa.CheckConstraint(
            TASK_RUN_CYCLE_CYCLE_NO_POSITIVE, name=op.f("ck_task_run_cycle_cycle_no_positive")
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "config_version_id"],
            ["task_config_version.task_id", "task_config_version.id"],
            name=op.f("fk_task_run_cycle_config_version"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["task.id"],
            name=op.f("fk_task_run_cycle_task_id_task"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_run_cycle")),
        sa.UniqueConstraint("task_id", "cycle_no", name=op.f("uq_task_run_cycle_task_id_cycle_no")),
        sa.UniqueConstraint("task_id", "id", name=op.f("uq_task_run_cycle_task_id_id")),
        comment="Publication cycles of a task; at most one open per task, never deleted.",
    )
    op.create_index(
        op.f("ix_task_run_cycle_task_id_open"),
        "task_run_cycle",
        ["task_id"],
        unique=True,
        postgresql_where=sa.text(OPEN_CYCLE),
        sqlite_where=sa.text(OPEN_CYCLE),
    )


def _create_task_trial_round() -> None:
    op.create_table(
        "task_trial_round",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Dry-run round identifier."),
        sa.Column(
            "task_id",
            sa.Uuid(),
            nullable=False,
            comment="Task the round belongs to; scopes the composite foreign keys.",
        ),
        sa.Column(
            "task_run_cycle_id",
            sa.Uuid(),
            nullable=False,
            comment="Publication cycle the round belongs to; a cycle of the same task.",
        ),
        sa.Column(
            "round_no",
            sa.Integer(),
            nullable=False,
            comment="Round number within the cycle; starts at 1 and is published once.",
        ),
        sa.Column(
            "guideline_version_id",
            sa.Uuid(),
            nullable=False,
            comment="Guideline version pinned when the round was published; same task.",
        ),
        sa.Column(
            "sampling_value",
            sa.Integer(),
            nullable=False,
            comment="Number of items actually selected for the round.",
        ),
        sa.Column(
            "prior_round_findings",
            sa.Text(),
            nullable=True,
            comment="Findings of the previous round; required from the second round on.",
        ),
        sa.Column(
            "guideline_change_summary",
            sa.Text(),
            nullable=True,
            comment="What changed in the guideline since the previous round; NULL if none.",
        ),
        sa.Column(
            "no_change_reason",
            sa.Text(),
            nullable=True,
            comment="Why the guideline did not change; NULL when a change summary is given.",
        ),
        sa.Column(
            "iaa_computation_status",
            sa.String(length=16),
            server_default=sa.text("'pending'"),
            nullable=False,
            comment="Whether the round's IAA is computed: pending, done or failed.",
        ),
        sa.Column(
            "created_by_user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that published the round.",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the round was published (UTC).",
        ),
        sa.Column(
            "completed_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment=(
                "When the round ended and moved to awaiting IAA confirmation (UTC); NULL before."
            ),
        ),
        sa.CheckConstraint(
            TASK_TRIAL_ROUND_IAA_STATUS_ALLOWED, name=op.f("ck_task_trial_round_iaa_status_allowed")
        ),
        sa.CheckConstraint(
            TASK_TRIAL_ROUND_GUIDELINE_CHANGE_REQUIRED,
            name=op.f("ck_task_trial_round_guideline_change_required"),
        ),
        sa.CheckConstraint(
            TASK_TRIAL_ROUND_PRIOR_FINDINGS_REQUIRED,
            name=op.f("ck_task_trial_round_prior_findings_required"),
        ),
        sa.CheckConstraint(
            TASK_TRIAL_ROUND_ROUND_NO_POSITIVE, name=op.f("ck_task_trial_round_round_no_positive")
        ),
        sa.CheckConstraint(
            TASK_TRIAL_ROUND_SAMPLING_VALUE_POSITIVE,
            name=op.f("ck_task_trial_round_sampling_value_positive"),
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("fk_task_trial_round_created_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "guideline_version_id"],
            ["task_guideline_version.task_id", "task_guideline_version.id"],
            name=op.f("fk_task_trial_round_guideline_version"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "task_run_cycle_id"],
            ["task_run_cycle.task_id", "task_run_cycle.id"],
            name=op.f("fk_task_trial_round_task_run_cycle"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_trial_round")),
        sa.UniqueConstraint("task_id", "id", name=op.f("uq_task_trial_round_task_id_id")),
        sa.UniqueConstraint(
            "task_run_cycle_id", "round_no", name=op.f("uq_task_trial_round_cycle_id_round_no")
        ),
        comment="Dry-run rounds of a publication cycle, numbered from 1 within the cycle.",
    )


def _create_task_sample_snapshot() -> None:
    op.create_table(
        "task_sample_snapshot",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Selection snapshot identifier."),
        sa.Column(
            "task_run_cycle_id",
            sa.Uuid(),
            nullable=False,
            comment="Publication cycle the snapshot was taken in.",
        ),
        sa.Column(
            "selection_seed",
            sa.String(),
            nullable=False,
            comment="Random seed this selection actually used.",
        ),
        sa.Column(
            "selection_algorithm_version",
            sa.String(),
            nullable=False,
            comment="Selection algorithm version this selection actually used.",
        ),
        sa.Column(
            "requested_sampling_value",
            sa.Integer(),
            nullable=True,
            comment="Number of items a dry run asked for; NULL for the official run.",
        ),
        sa.Column(
            "target_agreement_overrides",
            _json(),
            server_default=sa.text("'{}'"),
            nullable=False,
            comment="Agreement thresholds frozen at publication; an object, never JSON null.",
        ),
        sa.Column(
            "min_annotators",
            sa.Integer(),
            nullable=False,
            comment="Fewest annotators per item, frozen at publication; at least 2.",
        ),
        sa.Column(
            "selection_manifest_ref",
            sa.Text(),
            nullable=False,
            comment="Private, content-addressed location of the ordered public item id list.",
        ),
        sa.Column(
            "selected_item_digest",
            sa.CHAR(length=64),
            nullable=False,
            comment="Hex SHA-256 of the ordered public item id list.",
        ),
        sa.Column(
            "locked_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the selection was locked (UTC).",
        ),
        sa.Column(
            "locked_by_user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that published and locked the selection.",
        ),
        sa.CheckConstraint(
            TASK_SAMPLE_SNAPSHOT_MIN_ANNOTATORS_MINIMUM,
            name=op.f("ck_task_sample_snapshot_min_annotators_minimum"),
        ),
        sa.CheckConstraint(
            TASK_SAMPLE_SNAPSHOT_REQUESTED_SAMPLING_VALUE_POSITIVE,
            name=op.f("ck_task_sample_snapshot_requested_sampling_value_positive"),
        ),
        sa.ForeignKeyConstraint(
            ["locked_by_user_id"],
            ["users.id"],
            name=op.f("fk_task_sample_snapshot_locked_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_run_cycle_id"],
            ["task_run_cycle.id"],
            name=op.f("fk_task_sample_snapshot_task_run_cycle_id_task_run_cycle"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_sample_snapshot")),
        comment="Immutable selection records of publications; no item content or answer.",
    )


def _create_task_run() -> None:
    op.create_table(
        "task_run",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Run identifier."),
        sa.Column(
            "task_id",
            sa.Uuid(),
            nullable=False,
            comment="Task the run belongs to; scopes the composite foreign keys.",
        ),
        sa.Column(
            "task_run_cycle_id",
            sa.Uuid(),
            nullable=False,
            comment="Publication cycle of the run; a cycle of the same task.",
        ),
        sa.Column(
            "run_type",
            sa.String(length=16),
            nullable=False,
            comment="Annotation stage the run publishes: dry_run or official_run.",
        ),
        sa.Column(
            "trial_round_id",
            sa.Uuid(),
            nullable=True,
            comment="Dry-run round of the run; NULL for the official run.",
        ),
        sa.Column(
            "sample_snapshot_id",
            sa.Uuid(),
            nullable=False,
            comment="Selection snapshot of this run; a snapshot belongs to one run only.",
        ),
        sa.Column(
            "guideline_version_id",
            sa.Uuid(),
            nullable=False,
            comment="Guideline version of the run; a version of the same task.",
        ),
        sa.Column(
            "item_count",
            sa.Integer(),
            nullable=False,
            comment="Number of items in the run; at least 1.",
        ),
        sa.Column(
            "publication_idempotency_key",
            sa.String(),
            nullable=False,
            comment="Retry key of the publication request, so a retry publishes once.",
        ),
        sa.Column(
            "publication_request_digest",
            sa.CHAR(length=64),
            nullable=False,
            comment=(
                "Hex SHA-256 of the publication request, to reject a reused key with new content."
            ),
        ),
        sa.Column(
            "created_by_user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that published the run.",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the run was published (UTC).",
        ),
        sa.CheckConstraint(
            TASK_RUN_OFFICIAL_WITHOUT_ROUND, name=op.f("ck_task_run_official_without_round")
        ),
        sa.CheckConstraint(TASK_RUN_RUN_TYPE_ALLOWED, name=op.f("ck_task_run_run_type_allowed")),
        sa.CheckConstraint(
            TASK_RUN_ITEM_COUNT_POSITIVE, name=op.f("ck_task_run_item_count_positive")
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("fk_task_run_created_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["sample_snapshot_id"],
            ["task_sample_snapshot.id"],
            name=op.f("fk_task_run_sample_snapshot_id_task_sample_snapshot"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "guideline_version_id"],
            ["task_guideline_version.task_id", "task_guideline_version.id"],
            name=op.f("fk_task_run_guideline_version"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "task_run_cycle_id"],
            ["task_run_cycle.task_id", "task_run_cycle.id"],
            name=op.f("fk_task_run_task_run_cycle"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "trial_round_id"],
            ["task_trial_round.task_id", "task_trial_round.id"],
            name=op.f("fk_task_run_task_trial_round"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_run")),
        sa.UniqueConstraint("id", "task_run_cycle_id", name=op.f("uq_task_run_id_cycle_id")),
        sa.UniqueConstraint("sample_snapshot_id", name=op.f("uq_task_run_sample_snapshot_id")),
        sa.UniqueConstraint("task_id", "id", name=op.f("uq_task_run_task_id_id")),
        sa.UniqueConstraint(
            "trial_round_id",
            "publication_idempotency_key",
            name=op.f("uq_task_run_trial_round_id_publication_key"),
        ),
        comment="Published dry runs and official runs; at most one official run per task.",
    )
    op.create_index(
        op.f("ix_task_run_task_id_official"),
        "task_run",
        ["task_id"],
        unique=True,
        postgresql_where=sa.text(OFFICIAL_RUN),
        sqlite_where=sa.text(OFFICIAL_RUN),
    )
    op.create_index(
        op.f("ix_task_run_task_id_official_publication_key"),
        "task_run",
        ["task_id", "publication_idempotency_key"],
        unique=True,
        postgresql_where=sa.text(OFFICIAL_RUN),
        sqlite_where=sa.text(OFFICIAL_RUN),
    )


def _create_task_run_item() -> None:
    op.create_table(
        "task_run_item",
        sa.Column("task_run_id", sa.Uuid(), nullable=False, comment="Run the item belongs to."),
        sa.Column(
            "dataset_item_id",
            sa.Uuid(),
            nullable=False,
            comment="Public dataset item; no foreign key until the dataset tables land.",
        ),
        sa.Column(
            "task_run_cycle_id",
            sa.Uuid(),
            nullable=False,
            comment="Cycle of the parent run, repeated so one cycle never selects an item twice.",
        ),
        sa.Column(
            "list_position",
            sa.Integer(),
            nullable=False,
            comment="Position of the item in the run's list; starts at 1.",
        ),
        sa.CheckConstraint(
            TASK_RUN_ITEM_LIST_POSITION_POSITIVE,
            name=op.f("ck_task_run_item_list_position_positive"),
        ),
        sa.ForeignKeyConstraint(
            ["task_run_id", "task_run_cycle_id"],
            ["task_run.id", "task_run.task_run_cycle_id"],
            name=op.f("fk_task_run_item_task_run_cycle"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["task_run_id"],
            ["task_run.id"],
            name=op.f("fk_task_run_item_task_run_id_task_run"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("task_run_id", "dataset_item_id", name=op.f("pk_task_run_item")),
        sa.UniqueConstraint(
            "task_run_cycle_id",
            "dataset_item_id",
            name=op.f("uq_task_run_item_cycle_id_dataset_item_id"),
        ),
        sa.UniqueConstraint(
            "task_run_id", "list_position", name=op.f("uq_task_run_item_run_id_list_position")
        ),
        comment="Public dataset items of a run, in order; one item per cycle at most.",
    )


def _create_task_annotation_assignment() -> None:
    op.create_table(
        "task_annotation_assignment",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Annotation slot identifier."),
        sa.Column(
            "task_id",
            sa.Uuid(),
            nullable=False,
            comment="Task the slot belongs to; scopes the composite foreign keys.",
        ),
        sa.Column(
            "task_run_id",
            sa.Uuid(),
            nullable=False,
            comment="Run the slot belongs to; a run of the same task.",
        ),
        sa.Column(
            "dataset_item_id",
            sa.Uuid(),
            nullable=False,
            comment="Public dataset item of the slot; an item of the same run.",
        ),
        sa.Column(
            "slot_no",
            sa.Integer(),
            nullable=False,
            comment="Slot number within the item; starts at 1.",
        ),
        sa.Column(
            "assignee_membership_id",
            sa.Uuid(),
            nullable=True,
            comment="Membership currently assigned; NULL means waiting to be reassigned.",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the slot was created (UTC).",
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the assignee last changed (UTC).",
        ),
        sa.CheckConstraint(
            TASK_ANNOTATION_ASSIGNMENT_SLOT_NO_POSITIVE,
            name=op.f("ck_task_annotation_assignment_slot_no_positive"),
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "assignee_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name=op.f("fk_task_annotation_assignment_assignee"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "task_run_id"],
            ["task_run.task_id", "task_run.id"],
            name=op.f("fk_task_annotation_assignment_task_run"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_run_id", "dataset_item_id"],
            ["task_run_item.task_run_id", "task_run_item.dataset_item_id"],
            name=op.f("fk_task_annotation_assignment_task_run_item"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_annotation_assignment")),
        sa.UniqueConstraint(
            "task_id",
            "task_run_id",
            "id",
            name=op.f("uq_task_annotation_assignment_task_id_run_id_id"),
        ),
        sa.UniqueConstraint(
            "task_run_id",
            "dataset_item_id",
            "slot_no",
            name=op.f("uq_task_annotation_assignment_run_id_item_id_slot_no"),
        ),
        comment="Fixed annotation slots of run items and their current assignees.",
    )
    op.create_index(
        op.f("ix_task_annotation_assignment_task_id_assignee"),
        "task_annotation_assignment",
        ["task_id", "assignee_membership_id"],
        unique=False,
    )


def _create_submission() -> None:
    op.create_table(
        "submission",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Scoring job identifier."),
        sa.Column(
            "task_id",
            sa.Uuid(),
            nullable=False,
            comment="Task the job belongs to; scopes the composite foreign keys.",
        ),
        sa.Column(
            "task_run_id",
            sa.Uuid(),
            nullable=False,
            comment="Run being scored; a run of the same task.",
        ),
        sa.Column(
            "submitted_by_membership_id",
            sa.Uuid(),
            nullable=False,
            comment="Membership that triggered the job; a membership of the same task.",
        ),
        sa.Column(
            "idempotency_key",
            sa.String(),
            nullable=False,
            comment="Retry key of the request, so a retry creates one job.",
        ),
        sa.Column(
            "request_digest",
            sa.CHAR(length=64),
            nullable=False,
            comment="Hex SHA-256 of the request, to reject a reused key with new content.",
        ),
        sa.Column(
            "status",
            sa.String(length=16),
            server_default=sa.text("'pending'"),
            nullable=False,
            comment="Job status: pending, running, done or failed.",
        ),
        sa.Column(
            "celery_task_id",
            sa.String(),
            nullable=True,
            comment="Queue task id of the job; NULL before it is queued.",
        ),
        sa.Column(
            "failure_code",
            sa.String(length=64),
            nullable=True,
            comment="Safe failure code; required when failed, never a path or an answer.",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the job was received (UTC).",
        ),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the worker started computing (UTC); NULL before.",
        ),
        sa.Column(
            "finished_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the job finished (UTC); required when done or failed.",
        ),
        sa.CheckConstraint(SUBMISSION_FAILED_HAS_CODE, name=op.f("ck_submission_failed_has_code")),
        sa.CheckConstraint(SUBMISSION_STATUS_ALLOWED, name=op.f("ck_submission_status_allowed")),
        sa.CheckConstraint(
            SUBMISSION_FINISHED_HAS_TIME, name=op.f("ck_submission_finished_has_time")
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "submitted_by_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name=op.f("fk_submission_submitted_by_membership"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "task_run_id"],
            ["task_run.task_id", "task_run.id"],
            name=op.f("fk_submission_task_run"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_submission")),
        sa.UniqueConstraint("task_id", "id", name=op.f("uq_submission_task_id_id")),
        sa.UniqueConstraint(
            "task_run_id", "idempotency_key", name=op.f("uq_submission_task_run_id_idempotency_key")
        ),
        comment="Background scoring jobs of runs; no answer and no result is stored here.",
    )


def _create_annotation_record() -> None:
    op.create_table(
        "annotation_record",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Annotation record identifier."),
        sa.Column(
            "task_id",
            sa.Uuid(),
            nullable=False,
            comment="Task of the slot; first part of the review unit key.",
        ),
        sa.Column(
            "run_id",
            sa.Uuid(),
            nullable=False,
            comment="Run of the slot; second part of the review unit key.",
        ),
        sa.Column(
            "assignment_id",
            sa.Uuid(),
            nullable=False,
            comment="Annotation slot the record answers; third part of the review unit key.",
        ),
        sa.Column(
            "author_membership_id",
            sa.Uuid(),
            nullable=False,
            comment="Annotator membership that wrote the record; kept when the draft is abandoned.",
        ),
        sa.Column(
            "answer_payload",
            _json(),
            nullable=False,
            comment="The answer, one entry per output type; an object, never JSON null.",
        ),
        sa.Column(
            "note",
            sa.Text(),
            nullable=True,
            comment="The assignee's note; stored but not shown by any screen.",
        ),
        sa.Column(
            "version",
            sa.Integer(),
            nullable=False,
            comment="Optimistic lock version; starts at 1 and grows with each save.",
        ),
        sa.Column(
            "status",
            sa.String(length=16),
            nullable=False,
            comment="Record status: saved, submitted or abandoned.",
        ),
        sa.Column(
            "saved_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the record was last saved (UTC).",
        ),
        sa.Column(
            "submitted_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the record was submitted (UTC); NULL until then.",
        ),
        sa.Column(
            "abandoned_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the draft was abandoned (UTC); NULL unless abandoned.",
        ),
        sa.CheckConstraint(
            ANNOTATION_RECORD_ABANDONED_HAS_TIME,
            name=op.f("ck_annotation_record_abandoned_has_time"),
        ),
        sa.CheckConstraint(
            ANNOTATION_RECORD_SUBMITTED_HAS_TIME,
            name=op.f("ck_annotation_record_submitted_has_time"),
        ),
        sa.CheckConstraint(
            ANNOTATION_RECORD_STATUS_ALLOWED, name=op.f("ck_annotation_record_status_allowed")
        ),
        sa.CheckConstraint(
            ANNOTATION_RECORD_VERSION_POSITIVE, name=op.f("ck_annotation_record_version_positive")
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "author_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name=op.f("fk_annotation_record_author_membership"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "run_id", "assignment_id"],
            [
                "task_annotation_assignment.task_id",
                "task_annotation_assignment.task_run_id",
                "task_annotation_assignment.id",
            ],
            name=op.f("fk_annotation_record_assignment"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_annotation_record")),
        comment="Annotators' drafts and submissions per slot; at most one live per slot.",
    )
    op.create_index(
        op.f("ix_annotation_record_run_assignment_not_abandoned"),
        "annotation_record",
        ["run_id", "assignment_id"],
        unique=True,
        postgresql_where=sa.text(NOT_ABANDONED),
        sqlite_where=sa.text(NOT_ABANDONED),
    )
    op.create_index(
        op.f("ix_annotation_record_task_id_author_status"),
        "annotation_record",
        ["task_id", "author_membership_id", "status"],
        unique=False,
    )


def _create_annotation_history_event() -> None:
    op.create_table(
        "annotation_history_event",
        sa.Column("id", sa.Uuid(), nullable=False, comment="History event identifier."),
        sa.Column(
            "task_id",
            sa.Uuid(),
            nullable=False,
            comment="Task of the slot; first part of the review unit key.",
        ),
        sa.Column(
            "run_id",
            sa.Uuid(),
            nullable=False,
            comment="Run of the slot; second part of the review unit key.",
        ),
        sa.Column(
            "assignment_id",
            sa.Uuid(),
            nullable=False,
            comment="Annotation slot acted on; third part of the review unit key.",
        ),
        sa.Column(
            "event_no",
            sa.Integer(),
            nullable=False,
            comment="Order of the event within the slot; starts at 1.",
        ),
        sa.Column(
            "actor_membership_id",
            sa.Uuid(),
            nullable=False,
            comment="Membership that really took the action; a membership of the same task.",
        ),
        sa.Column(
            "actor_task_role",
            sa.String(length=24),
            nullable=False,
            comment="Task role of the actor when acting, kept as a snapshot.",
        ),
        sa.Column(
            "account_session_id",
            sa.Uuid(),
            nullable=True,
            comment="Sign-in session the action was taken in; NULL when unknown, never guessed.",
        ),
        sa.Column(
            "action",
            sa.String(length=24),
            nullable=False,
            comment="Action taken; one of the eight history actions.",
        ),
        sa.Column(
            "output_key",
            sa.String(length=120),
            nullable=True,
            comment="Output type the action concerns; NULL for the whole slot.",
        ),
        sa.Column(
            "reason",
            sa.Text(),
            nullable=False,
            comment="Reason given for the action; empty when none, always written.",
        ),
        sa.Column(
            "result_snapshot",
            _json(),
            nullable=True,
            comment=(
                "Answer after the action, without source text or dataset fields; required when the "
                "action changes the answer."
            ),
        ),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When timing of the work started (UTC); set with lead_time_ms or not at all.",
        ),
        sa.Column(
            "lead_time_ms",
            sa.Integer(),
            nullable=True,
            comment="Visible-page time spent, in milliseconds; NULL when it cannot be measured.",
        ),
        sa.Column(
            "occurred_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the action completed (UTC).",
        ),
        sa.Column(
            "annotation_record_id",
            sa.Uuid(),
            nullable=True,
            comment="Source annotation record of the event, if any.",
        ),
        sa.Column(
            "review_revision_id",
            sa.Uuid(),
            nullable=True,
            comment="Source review revision of the event, if any; no foreign key yet.",
        ),
        sa.Column(
            "arbitration_vote_id",
            sa.Uuid(),
            nullable=True,
            comment="Source arbitration vote of the event, if any; no foreign key yet.",
        ),
        sa.Column(
            "exception_resolution_id",
            sa.Uuid(),
            nullable=True,
            comment="Source exception resolution of the event, if any; no foreign key yet.",
        ),
        sa.CheckConstraint(
            ANNOTATION_HISTORY_EVENT_ACTION_ALLOWED,
            name=op.f("ck_annotation_history_event_action_allowed"),
        ),
        sa.CheckConstraint(
            ANNOTATION_HISTORY_EVENT_SNAPSHOT_FOR_ANSWER_CHANGES,
            name=op.f("ck_annotation_history_event_snapshot_for_answer_changes"),
        ),
        sa.CheckConstraint(
            ANNOTATION_HISTORY_EVENT_ONE_SOURCE_AT_MOST,
            name=op.f("ck_annotation_history_event_one_source_at_most"),
        ),
        sa.CheckConstraint(
            ANNOTATION_HISTORY_EVENT_LEAD_TIME_PAIR,
            name=op.f("ck_annotation_history_event_lead_time_pair"),
        ),
        sa.CheckConstraint(
            ANNOTATION_HISTORY_EVENT_EVENT_NO_POSITIVE,
            name=op.f("ck_annotation_history_event_event_no_positive"),
        ),
        sa.CheckConstraint(
            ANNOTATION_HISTORY_EVENT_LEAD_TIME_NONNEGATIVE,
            name=op.f("ck_annotation_history_event_lead_time_nonnegative"),
        ),
        sa.ForeignKeyConstraint(
            ["account_session_id"],
            ["account_session.id"],
            name=op.f("fk_annotation_history_event_account_session"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "actor_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name=op.f("fk_annotation_history_event_actor_membership"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "run_id", "assignment_id"],
            [
                "task_annotation_assignment.task_id",
                "task_annotation_assignment.task_run_id",
                "task_annotation_assignment.id",
            ],
            name=op.f("fk_annotation_history_event_assignment"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_annotation_history_event")),
        sa.UniqueConstraint(
            "run_id",
            "assignment_id",
            "event_no",
            name=op.f("uq_annotation_history_event_run_assignment_event_no"),
        ),
        comment="Append-only history of annotation and review actions per slot.",
    )
    op.create_index(
        op.f("ix_annotation_history_event_occurred_at"),
        "annotation_history_event",
        ["occurred_at"],
        unique=False,
    )


def upgrade() -> None:
    """Create the nine annotation work tables and their indexes, parents first."""
    _create_task_run_cycle()
    _create_task_trial_round()
    _create_task_sample_snapshot()
    _create_task_run()
    _create_task_run_item()
    _create_task_annotation_assignment()
    _create_submission()
    _create_annotation_record()
    _create_annotation_history_event()


def downgrade() -> None:
    """Drop the nine annotation work tables, children first; their indexes go with them."""
    op.drop_table("annotation_history_event")
    op.drop_table("annotation_record")
    op.drop_table("submission")
    op.drop_table("task_annotation_assignment")
    op.drop_table("task_run_item")
    op.drop_table("task_run")
    op.drop_table("task_sample_snapshot")
    op.drop_table("task_trial_round")
    op.drop_table("task_run_cycle")
