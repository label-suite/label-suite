"""add task member tables

Adds the third batch of ``task`` columns, ``min_annotators`` (default 2, CHECK
``ck_task_min_annotators_minimum``) and ``reset_setting_keys`` (default ``[]``); the unique
index ``uq_task_membership_task_id_id`` on ``task_membership(task_id, id)``; and the tables
``task_reviewer_roster_member`` and ``task_member_invitation`` (data-table-dictionary §五;
task-members-settings system-design §資料模型異動). They share one revision because the
roster's composite foreign key needs the new index, and the member settings need all of
them at once.

No existing table is rebuilt, on either tier, so the ``RESTRICT`` references to ``task``
and ``task_membership`` and the deferred composite foreign keys on ``task`` are untouched,
and the revision runs with rows in ``task``. Existing tasks take the server defaults:
``min_annotators`` 2 and an empty ``reset_setting_keys``.

``op.add_column`` does not emit a ``CheckConstraint`` attached to a column, and
``op.create_check_constraint`` on SQLite needs the whole table rebuilt, so
``min_annotators`` is added with one raw DDL statement that carries the CHECK as a column
constraint, the same text on SQLite and PostgreSQL (a constant default does not rewrite
the table on PostgreSQL). The condition is the module-level ``MIN_ANNOTATORS_CONDITION``
passed through ``sa.CheckConstraint(..., name=op.f(...))``, so
``tests/unit/test_check_constraints_match_migrations.py`` reads it with ``ast``.
PostgreSQL gets that column's comment with ``alter_column``; SQLite keeps no comments.
``INVITATION_ROLE_CHECK`` is a module-level constant for the same test. Timestamp columns
use ``sa.DateTime(timezone=True)``, the DDL that the models' ``UtcDateTime`` renders, so
this file does not depend on application code.

Downgrade drops, in order, the roster table, the invitation table, the unique index and
the two columns. SQLite drops the columns with its native ``DROP COLUMN`` (3.35 and later),
allowed because the column's CHECK names only that column; PostgreSQL drops the CHECK with
its column.

Data loss: none on upgrade. Downgrade loses the review rosters, the pending invitations
(their links stop working), every task's minimum annotator count and its reset marks.

Revision ID: 5fc62f3609c4
Revises: be8c6af4c475
Create Date: 2026-12-17 09:00:00.000000
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "5fc62f3609c4"
down_revision: str | Sequence[str] | None = "be8c6af4c475"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

MIN_ANNOTATORS_CONDITION = "min_annotators >= 2"
"""Condition of ``ck_task_min_annotators_minimum``."""

INVITATION_ROLE_CHECK = "task_role IN ('reviewer', 'annotator')"
"""Condition of ``ck_task_member_invitation_task_role_allowed``."""

MIN_ANNOTATORS_COMMENT = "Fewest annotators per record; at least 2, and 2 for every task at first."
MEMBERSHIP_PARENT_INDEX = "uq_task_membership_task_id_id"


def _json() -> sa.types.TypeEngine[Any]:
    return sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def _add_min_annotators() -> None:
    """Add ``min_annotators`` with its CHECK as a column constraint, without a rebuild."""
    check = sa.CheckConstraint(
        MIN_ANNOTATORS_CONDITION, name=op.f("ck_task_min_annotators_minimum")
    )
    op.execute(
        "ALTER TABLE task ADD COLUMN min_annotators INTEGER NOT NULL DEFAULT 2 "
        f"CONSTRAINT {check.name} CHECK ({check.sqltext})"
    )
    if op.get_bind().dialect.name == "postgresql":
        op.alter_column(
            "task",
            "min_annotators",
            existing_type=sa.Integer(),
            existing_nullable=False,
            existing_server_default=sa.text("2"),
            comment=MIN_ANNOTATORS_COMMENT,
        )


def _create_task_reviewer_roster_member() -> None:
    op.create_table(
        "task_reviewer_roster_member",
        sa.Column("task_id", sa.Uuid(), nullable=False, comment="Task the roster belongs to."),
        sa.Column(
            "reviewer_membership_id",
            sa.Uuid(),
            nullable=False,
            comment="Reviewer membership on the roster; with task_id, a membership of this task.",
        ),
        sa.Column(
            "can_arbitrate",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
            comment="Whether the reviewer is also on the arbitrator roster.",
        ),
        sa.Column(
            "sort_order",
            sa.Integer(),
            nullable=False,
            comment="Display order of the reviewer on the roster.",
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["task.id"],
            name=op.f("fk_task_reviewer_roster_member_task_id_task"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "reviewer_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name=op.f("fk_task_reviewer_roster_member_task_id_task_membership"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint(
            "task_id", "reviewer_membership_id", name=op.f("pk_task_reviewer_roster_member")
        ),
        comment="Reviewer roster of a task; arbitrators are the rows that can arbitrate.",
    )


def _create_task_member_invitation() -> None:
    op.create_table(
        "task_member_invitation",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Invitation identifier."),
        sa.Column("task_id", sa.Uuid(), nullable=False, comment="Task the invitation is for."),
        sa.Column(
            "email",
            sa.String(length=254),
            nullable=False,
            comment="Invited email, normalised the same way as users.email.",
        ),
        sa.Column(
            "task_role",
            sa.String(length=24),
            nullable=False,
            comment="Task role offered: reviewer or annotator.",
        ),
        sa.Column(
            "token_hash",
            sa.CHAR(length=64),
            nullable=False,
            comment="Hex SHA-256 of the link token; the raw token is never stored.",
        ),
        sa.Column(
            "invited_by_user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that sent the invitation.",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the invitation was sent (UTC).",
        ),
        sa.CheckConstraint(
            INVITATION_ROLE_CHECK, name=op.f("ck_task_member_invitation_task_role_allowed")
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["task.id"],
            name=op.f("fk_task_member_invitation_task_id_task"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["invited_by_user_id"],
            ["users.id"],
            name=op.f("fk_task_member_invitation_invited_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_member_invitation")),
        sa.UniqueConstraint(
            "task_id",
            "email",
            "task_role",
            name="uq_task_member_invitation_task_id_email_task_role",
        ),
        sa.UniqueConstraint("token_hash", name="uq_task_member_invitation_token_hash"),
        comment="Pending email invitations to join a task; deleted on accept or removal.",
    )


def upgrade() -> None:
    """Add the two task columns, the membership parent key and the two member tables."""
    _add_min_annotators()
    op.add_column(
        "task",
        sa.Column(
            "reset_setting_keys",
            _json(),
            server_default=sa.text("'[]'"),
            nullable=False,
            comment=(
                "Setting keys reset by an impact confirmation and not saved again since; "
                "an empty list means none."
            ),
        ),
    )
    op.create_index(MEMBERSHIP_PARENT_INDEX, "task_membership", ["task_id", "id"], unique=True)
    _create_task_member_invitation()
    _create_task_reviewer_roster_member()


def downgrade() -> None:
    """Drop the roster, the invitations, the membership parent key and the two columns."""
    op.drop_table("task_reviewer_roster_member")
    op.drop_table("task_member_invitation")
    op.drop_index(MEMBERSHIP_PARENT_INDEX, table_name="task_membership")
    op.drop_column("task", "min_annotators")
    op.drop_column("task", "reset_setting_keys")
