"""create task tables

Creates ``task`` (its first nine columns), ``task_config_version`` and ``task_membership``
(data-table-dictionary §五; task-layer-authz design D6, D7). No row is written.

``task`` and ``task_config_version`` refer to each other: the task's
``(id, current_config_version_id)`` is a composite foreign key
``fk_task_id_task_config_version`` to ``task_config_version(task_id, id)``, declared
``DEFERRABLE INITIALLY DEFERRED`` so a task and its first version are written in one
transaction and checked on commit. The two tiers build it differently, and neither uses
``batch_alter_table``: PostgreSQL creates the three tables and then adds the foreign key
with ``ALTER TABLE``; SQLite, which cannot add a constraint to an existing table, writes it
inside ``CREATE TABLE task`` (SQLite allows a reference to a table created later). A batch
rebuild was rejected because rebuilding a table that ``RESTRICT`` foreign keys point at and
that holds rows fails when the old table is dropped.

The unique key of a membership is the partial unique index
``ix_task_membership_task_user_role_not_removed``, written the same way as
``users.is_seeder`` (``postgresql_where`` / ``sqlite_where``), so a removed row does not stop
the same account rejoining with the same role. The three CHECK conditions the models build
from application constants are module-level string constants here, so
``tests/unit/test_check_constraints_match_migrations.py`` can read them with ``ast``.
Timestamp columns use ``sa.DateTime(timezone=True)``, the DDL that the models'
``UtcDateTime`` renders, so this file does not depend on application code.

Data loss on downgrade: ``downgrade`` drops the three tables together with their rows. On
PostgreSQL it drops the deferred foreign key first. On SQLite it first deletes the rows,
memberships, versions, then tasks, so the implicit delete each ``DROP TABLE`` performs finds
no row to check and the statements open one transaction (raw DML, backend-agent-rules B5,
exception 1). A database where tasks have been created must not be downgraded past this
revision.

Revision ID: c5917723a094
Revises: 504d4e0682a9
Create Date: 2026-12-10 15:43:17.567836
"""

from collections.abc import Sequence
from datetime import datetime

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "c5917723a094"
down_revision: str | Sequence[str] | None = "504d4e0682a9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TASK_STATUS_CHECK = (
    "status IN ('draft', 'dry_run_in_progress', 'waiting_iaa_confirmation', "
    "'official_run_in_progress', 'completed')"
)
"""Condition of ``ck_task_status_allowed``; equals the model's text built from ``TASK_STATUSES``."""

TASK_ROLE_CHECK = "task_role IN ('project_leader', 'reviewer', 'annotator')"
"""Condition of ``ck_task_membership_task_role_allowed``, built from ``TASK_ROLES``."""

MEMBERSHIP_STATUS_CHECK = "membership_status IN ('invited', 'active', 'disabled', 'removed')"
"""Condition of ``ck_task_membership_membership_status_allowed``, from ``MEMBERSHIP_STATUSES``."""

NOT_REMOVED = "membership_status <> 'removed'"
"""Predicate of the partial unique index on memberships: only rows that are not removed."""

DEFERRED_FK = "fk_task_id_task_config_version"


def _utc(name: str, *, nullable: bool, comment: str) -> sa.Column[datetime]:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable, comment=comment)


def _deferred_fk() -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["id", "current_config_version_id"],
        ["task_config_version.task_id", "task_config_version.id"],
        name=op.f(DEFERRED_FK),
        deferrable=True,
        initially="DEFERRED",
    )


def _create_task(*, inline_deferred_fk: bool) -> None:
    extra = [_deferred_fk()] if inline_deferred_fk else []
    op.create_table(
        "task",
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
        *extra,
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task")),
        comment="Tasks; holds only the current settings and version pointers.",
    )
    op.create_index("ix_task_updated_at_id", "task", ["updated_at", "id"], unique=False)


def _create_task_config_version() -> None:
    op.create_table(
        "task_config_version",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Configuration version identifier."),
        sa.Column("task_id", sa.Uuid(), nullable=False, comment="Task this version belongs to."),
        sa.Column(
            "version_no",
            sa.Integer(),
            nullable=False,
            comment="Version number within the task; starts at 1 and goes up by one.",
        ),
        sa.Column(
            "config_payload",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            nullable=False,
            comment="Complete task configuration; its shape is driven by the output-type settings.",
        ),
        sa.Column(
            "content_digest",
            sa.CHAR(length=64),
            nullable=False,
            comment="Digest of the configuration, to tell whether it really changed.",
        ),
        _utc("created_at", nullable=False, comment="When the version was saved (UTC)."),
        sa.CheckConstraint(
            "version_no >= 1", name=op.f("ck_task_config_version_version_no_positive")
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["task.id"],
            name=op.f("fk_task_config_version_task_id_task"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_config_version")),
        sa.UniqueConstraint(
            "task_id", "version_no", name="uq_task_config_version_task_id_version_no"
        ),
        sa.UniqueConstraint("task_id", "id", name="uq_task_config_version_task_id_id"),
        comment="Immutable configuration snapshots of a task, one row per version.",
    )


def _create_task_membership() -> None:
    op.create_table(
        "task_membership",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Membership identifier."),
        sa.Column("task_id", sa.Uuid(), nullable=False, comment="Task the role is held in."),
        sa.Column("user_id", sa.Uuid(), nullable=False, comment="Account that holds the role."),
        sa.Column(
            "task_role",
            sa.String(length=24),
            nullable=False,
            comment="Task role; decided on joining and read-only afterwards.",
        ),
        sa.Column(
            "membership_status",
            sa.String(length=16),
            nullable=False,
            comment="Member status: invited, active, disabled, or removed (row kept on removal).",
        ),
        _utc(
            "last_activity_at",
            nullable=True,
            comment="When the member last worked in the task (UTC); NULL before.",
        ),
        _utc("created_at", nullable=False, comment="When the account joined with this role (UTC)."),
        _utc("updated_at", nullable=False, comment="When the member status last changed (UTC)."),
        sa.CheckConstraint(TASK_ROLE_CHECK, name=op.f("ck_task_membership_task_role_allowed")),
        sa.CheckConstraint(
            MEMBERSHIP_STATUS_CHECK, name=op.f("ck_task_membership_membership_status_allowed")
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["task.id"],
            name=op.f("fk_task_membership_task_id_task"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_task_membership_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_membership")),
        comment="Task roles held by accounts; one row per task, account and role.",
    )
    op.create_index(
        "ix_task_membership_user_status",
        "task_membership",
        ["user_id", "membership_status"],
        unique=False,
    )
    op.create_index(
        "ix_task_membership_task_user_role_not_removed",
        "task_membership",
        ["task_id", "user_id", "task_role"],
        unique=True,
        postgresql_where=sa.text(NOT_REMOVED),
        sqlite_where=sa.text(NOT_REMOVED),
    )


def upgrade() -> None:
    """Create the three tables; the deferred composite foreign key differs per tier."""
    is_postgresql = op.get_bind().dialect.name == "postgresql"
    _create_task(inline_deferred_fk=not is_postgresql)
    _create_task_config_version()
    _create_task_membership()
    if is_postgresql:
        op.create_foreign_key(
            op.f(DEFERRED_FK),
            "task",
            "task_config_version",
            ["id", "current_config_version_id"],
            ["task_id", "id"],
            deferrable=True,
            initially="DEFERRED",
        )


def downgrade() -> None:
    """Drop the three tables and their rows; see the module docstring for the tier paths."""
    if op.get_bind().dialect.name == "postgresql":
        op.drop_constraint(op.f(DEFERRED_FK), "task", type_="foreignkey")
    else:
        op.execute("DELETE FROM task_membership")
        op.execute("DELETE FROM task_config_version")
        op.execute("DELETE FROM task")
    op.drop_index("ix_task_membership_task_user_role_not_removed", table_name="task_membership")
    op.drop_index("ix_task_membership_user_status", table_name="task_membership")
    op.drop_table("task_membership")
    op.drop_table("task_config_version")
    op.drop_index("ix_task_updated_at_id", table_name="task")
    op.drop_table("task")
