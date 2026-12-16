"""add task creation tables

Creates ``task_guideline_version`` and ``task_creation_request`` and adds the second batch
of ``task`` columns that task creation writes: ``current_guideline_version_id``,
``sampling_value``, ``isolation_enabled`` and ``force_guideline``, with the CHECK
``ck_task_sampling_value_positive`` and the deferred composite foreign key
``fk_task_id_task_guideline_version`` from ``(id, current_guideline_version_id)`` to
``task_guideline_version(task_id, id)`` (data-table-dictionary §五; task-new-create design
D10). The three changes share one revision: the guideline table must exist before ``task``
can point at it, and the creation request table refers to ``task``. No row is written.

Both directions run only while ``task`` is empty, and stop with an explanation otherwise.
Before this revision no endpoint creates a task, so a deployed database has none. Upgrade
needs it because the new columns are ``NOT NULL`` without a value an existing task could
take, and because SQLite can only add the CHECK and the deferred foreign key by rebuilding
``task``, whose drop would hit the ``RESTRICT`` references of configuration versions and
memberships. Downgrade needs it so it never silently drops guideline versions and creation
requests. The row count is read with a Core ``select``, not raw SQL.

The two tiers change ``task`` differently, and neither uses ``batch_alter_table``.
PostgreSQL adds the columns with ``ALTER TABLE ADD COLUMN`` (allowed as ``NOT NULL`` on an
empty table) and adds the CHECK and the deferred foreign key with ``ALTER TABLE ADD
CONSTRAINT``. SQLite drops the empty ``task`` and creates it again in the new shape with
both deferred foreign keys written inside ``CREATE TABLE`` (as ``c5917723a094`` does), then
recreates ``ix_task_updated_at_id``; with ``PRAGMA foreign_keys`` on, dropping an empty
table finds no row to check, and the referencing tables resolve the new ``task`` by name.
Downgrade reverses this: PostgreSQL drops the constraints and columns, SQLite rebuilds the
first-batch shape.

``SAMPLING_CHECK``, ``GUIDELINE_VERSION_CHECK`` and ``EXPIRY_CHECK`` are module-level string
constants so ``tests/unit/test_check_constraints_match_migrations.py`` can read them with
``ast``. Timestamp columns use ``sa.DateTime(timezone=True)``, the DDL that the models'
``UtcDateTime`` renders, so this file does not depend on application code.

Data loss: none on upgrade. Downgrade drops the two tables and the four columns, but only
runs while ``task`` is empty, when the two tables are empty too.

Revision ID: be8c6af4c475
Revises: 62c090bfe99d
Create Date: 2026-12-16 02:43:00.000000
"""

from collections.abc import Sequence
from datetime import datetime
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "be8c6af4c475"
down_revision: str | Sequence[str] | None = "62c090bfe99d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TASK_STATUS_CHECK = (
    "status IN ('draft', 'dry_run_in_progress', 'waiting_iaa_confirmation', "
    "'official_run_in_progress', 'completed')"
)
"""Condition of ``ck_task_status_allowed``, as ``c5917723a094`` wrote it; kept on rebuild."""

SAMPLING_CHECK = "sampling_value >= 1"
"""Condition of ``ck_task_sampling_value_positive``."""

GUIDELINE_VERSION_CHECK = "version_no >= 1"
"""Condition of ``ck_task_guideline_version_version_no_positive``."""

EXPIRY_CHECK = "expires_at > created_at"
"""Condition of ``ck_task_creation_request_expires_after_created``."""

CONFIG_FK = "fk_task_id_task_config_version"
GUIDELINE_FK = "fk_task_id_task_guideline_version"
EMPTY_LIST = "'[]'"


def _utc(name: str, *, nullable: bool, comment: str) -> sa.Column[datetime]:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable, comment=comment)


def _json() -> sa.types.TypeEngine[Any]:
    return sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def _stop_unless_task_is_empty(direction: str) -> None:
    """Raise when ``task`` has rows; the revision changes it only while it is empty."""
    count = op.get_bind().execute(sa.select(sa.func.count()).select_from(sa.table("task")))
    rows = count.scalar_one()
    if rows:
        raise RuntimeError(
            f"task has {rows} row(s); {direction} of revision {revision} changes task only "
            "while it is empty. Delete those tasks (with their configuration versions, "
            "guideline versions, memberships and creation requests) or stay on the current "
            "revision."
        )


def _deferred_fk(name: str, column: str, parent: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["id", column],
        [f"{parent}.task_id", f"{parent}.id"],
        name=op.f(name),
        deferrable=True,
        initially="DEFERRED",
    )


def _first_batch_columns() -> list[sa.Column[Any]]:
    return [
        sa.Column("id", sa.Uuid(), nullable=False, comment="Task identifier; never edited."),
        sa.Column(
            "created_by_user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that created the task; never changes.",
        ),
        sa.Column(
            "current_config_version_id",
            sa.Uuid(),
            nullable=False,
            comment=(
                "Current configuration version; with id, a deferred foreign key to a version "
                "of this same task."
            ),
        ),
        sa.Column(
            "name",
            sa.String(length=100),
            nullable=False,
            comment="Task name, at most 100 characters; may repeat across tasks.",
        ),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            comment="Task status key; changed only by the task state machine.",
        ),
        _utc(
            "archived_at",
            nullable=True,
            comment="When the task was archived (UTC); NULL while not archived.",
        ),
        sa.Column(
            "archived_by_user_id",
            sa.Uuid(),
            nullable=True,
            comment="Account that archived the task; set and cleared together with archived_at.",
        ),
        _utc("created_at", nullable=False, comment="When the task was created (UTC)."),
        _utc(
            "updated_at",
            nullable=False,
            comment="When the task was last changed (UTC); the list sorts by it.",
        ),
    ]


def _second_batch_columns() -> list[sa.Column[Any]]:
    return [
        sa.Column(
            "current_guideline_version_id",
            sa.Uuid(),
            nullable=False,
            comment=(
                "Current guideline version; with id, a deferred foreign key to a version of "
                "this same task."
            ),
        ),
        sa.Column(
            "sampling_value",
            sa.Integer(),
            nullable=False,
            comment="Records sampled per round; at least 1 and below the dataset's record count.",
        ),
        sa.Column(
            "isolation_enabled",
            sa.Boolean(),
            server_default=sa.true(),
            nullable=False,
            comment="Whether data isolation is on; on by default.",
        ),
        sa.Column(
            "force_guideline",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
            comment=(
                "Whether the guideline is shown before annotating starts; a display policy, "
                "so changing it makes no new guideline version."
            ),
        ),
    ]


def _create_task_on_sqlite(*, second_batch: bool) -> None:
    """Create ``task`` with both deferred foreign keys inline, plus its index."""
    extra: list[sa.Column[Any] | sa.Constraint] = []
    if second_batch:
        extra = [
            *_second_batch_columns(),
            sa.CheckConstraint(SAMPLING_CHECK, name=op.f("ck_task_sampling_value_positive")),
            _deferred_fk(GUIDELINE_FK, "current_guideline_version_id", "task_guideline_version"),
        ]
    op.create_table(
        "task",
        *_first_batch_columns(),
        *extra,
        sa.CheckConstraint(TASK_STATUS_CHECK, name=op.f("ck_task_status_allowed")),
        sa.CheckConstraint("length(name) <= 100", name=op.f("ck_task_name_length")),
        sa.CheckConstraint(
            "(archived_at IS NULL AND archived_by_user_id IS NULL)"
            " OR (archived_at IS NOT NULL AND archived_by_user_id IS NOT NULL)",
            name=op.f("ck_task_archived_pair"),
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("fk_task_created_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["archived_by_user_id"],
            ["users.id"],
            name=op.f("fk_task_archived_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        _deferred_fk(CONFIG_FK, "current_config_version_id", "task_config_version"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task")),
        comment="Tasks; holds only the current settings and version pointers.",
    )
    op.create_index("ix_task_updated_at_id", "task", ["updated_at", "id"], unique=False)


def _rebuild_task_on_sqlite(*, second_batch: bool) -> None:
    op.drop_index("ix_task_updated_at_id", table_name="task")
    op.drop_table("task")
    _create_task_on_sqlite(second_batch=second_batch)


def _create_task_guideline_version() -> None:
    op.create_table(
        "task_guideline_version",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Guideline version identifier."),
        sa.Column("task_id", sa.Uuid(), nullable=False, comment="Task this version belongs to."),
        sa.Column(
            "version_no",
            sa.Integer(),
            nullable=False,
            comment="Version number within the task; starts at 1 and goes up when content changes.",
        ),
        sa.Column(
            "annotator_guideline_text",
            sa.Text(),
            server_default="",
            nullable=False,
            comment="Guideline text for annotators; an empty string means none.",
        ),
        sa.Column(
            "annotator_guideline_assets",
            _json(),
            server_default=sa.text(EMPTY_LIST),
            nullable=False,
            comment=(
                "Annotator attachments in upload order: object key, file name, media type "
                "and byte size of each."
            ),
        ),
        sa.Column(
            "reviewer_guideline_text",
            sa.Text(),
            server_default="",
            nullable=False,
            comment="Guideline text for reviewers, kept apart from the annotator group.",
        ),
        sa.Column(
            "reviewer_guideline_assets",
            _json(),
            server_default=sa.text(EMPTY_LIST),
            nullable=False,
            comment=(
                "Reviewer attachments in upload order, kept apart from the annotator group; "
                "never served to annotators."
            ),
        ),
        sa.Column(
            "content_digest",
            sa.CHAR(length=64),
            nullable=False,
            comment="Digest of the two texts and two attachment lists, to tell a real change.",
        ),
        _utc("created_at", nullable=False, comment="When the version was saved (UTC)."),
        sa.CheckConstraint(
            GUIDELINE_VERSION_CHECK,
            name=op.f("ck_task_guideline_version_version_no_positive"),
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["task.id"],
            name=op.f("fk_task_guideline_version_task_id_task"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_guideline_version")),
        sa.UniqueConstraint(
            "task_id", "version_no", name="uq_task_guideline_version_task_id_version_no"
        ),
        sa.UniqueConstraint("task_id", "id", name="uq_task_guideline_version_task_id_id"),
        comment="Immutable guideline snapshots of a task, one row per version.",
    )


def _create_task_creation_request() -> None:
    op.create_table(
        "task_creation_request",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Creation request identifier."),
        sa.Column("user_id", sa.Uuid(), nullable=False, comment="Account that sent the request."),
        sa.Column(
            "idempotency_key",
            sa.Uuid(),
            nullable=False,
            comment="Browser-made key shared by every send of one creation; unique per account.",
        ),
        sa.Column(
            "request_digest",
            sa.CHAR(length=64),
            nullable=False,
            comment="SHA-256 of the normalised request content and attachments.",
        ),
        sa.Column(
            "task_id",
            sa.Uuid(),
            nullable=False,
            comment="Task the request created; at most one row per task.",
        ),
        _utc("created_at", nullable=False, comment="When the request was accepted (UTC)."),
        _utc(
            "expires_at",
            nullable=False,
            comment="When the replay guarantee ends (UTC); later than created_at.",
        ),
        sa.CheckConstraint(
            EXPIRY_CHECK, name=op.f("ck_task_creation_request_expires_after_created")
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["task.id"],
            name=op.f("fk_task_creation_request_task_id_task"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_task_creation_request_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_creation_request")),
        sa.UniqueConstraint("task_id", name="uq_task_creation_request_task_id"),
        sa.UniqueConstraint(
            "user_id",
            "idempotency_key",
            name="uq_task_creation_request_user_id_idempotency_key",
        ),
        comment="Successful task creations kept for replays, one row per created task.",
    )


def upgrade() -> None:
    """Add the guideline and creation request tables and the second batch of task columns."""
    _stop_unless_task_is_empty("upgrade")
    if op.get_bind().dialect.name == "postgresql":
        _create_task_guideline_version()
        for column in _second_batch_columns():
            op.add_column("task", column)
        op.create_check_constraint(op.f("ck_task_sampling_value_positive"), "task", SAMPLING_CHECK)
        op.create_foreign_key(
            op.f(GUIDELINE_FK),
            "task",
            "task_guideline_version",
            ["id", "current_guideline_version_id"],
            ["task_id", "id"],
            deferrable=True,
            initially="DEFERRED",
        )
    else:
        _rebuild_task_on_sqlite(second_batch=True)
        _create_task_guideline_version()
    _create_task_creation_request()


def downgrade() -> None:
    """Drop the two tables and the second batch of task columns; ``task`` must be empty."""
    _stop_unless_task_is_empty("downgrade")
    op.drop_table("task_creation_request")
    if op.get_bind().dialect.name == "postgresql":
        op.drop_constraint(op.f(GUIDELINE_FK), "task", type_="foreignkey")
        op.drop_constraint(op.f("ck_task_sampling_value_positive"), "task", type_="check")
        for column in reversed(_second_batch_columns()):
            op.drop_column("task", column.name)
        op.drop_table("task_guideline_version")
    else:
        op.drop_table("task_guideline_version")
        _rebuild_task_on_sqlite(second_batch=False)
