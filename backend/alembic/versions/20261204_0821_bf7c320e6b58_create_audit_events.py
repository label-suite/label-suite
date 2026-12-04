"""create audit events

Creates ``audit_events``, the shared append-only audit log (ADR-008 D6). The CHECK
``ck_audit_events_actor_matches_role`` makes ``actor_user_id`` null exactly when
``actor_role`` is ``system``. ``actor_user_id`` refers to ``users.id`` with RESTRICT;
``task_id`` has no foreign key until the ``task`` table lands. Three indexes serve the
reads by target, by task and by time. No row is written.

The primary key is ``BIGINT`` on PostgreSQL and ``INTEGER`` on SQLite, where only an
``INTEGER PRIMARY KEY`` is the auto-incrementing rowid alias. ``occurred_at`` uses
``sa.DateTime(timezone=True)``, the DDL that the model's ``UtcDateTime`` renders, so
this file does not depend on application code.

Append-only protection is raw DDL, the second exception of backend-agent-rules B5:
neither tier has a portable construct for it. PostgreSQL gets the plpgsql function
``audit_events_reject_change()`` behind a ``BEFORE UPDATE OR DELETE FOR EACH ROW`` and
a ``BEFORE TRUNCATE FOR EACH STATEMENT`` trigger; SQLite gets ``BEFORE UPDATE`` and
``BEFORE DELETE`` triggers, a ``BEFORE INSERT`` trigger that rejects an insert reusing
an existing positive ``id``, and an ``AFTER INSERT`` trigger that rejects a non-positive
``id``, all of which ``RAISE(ABORT)``. SQLite shows ``NEW.id`` as ``-1`` in a
``BEFORE INSERT`` trigger when the insert leaves ``id`` to auto-increment, so the reuse
check only looks at positive values; the non-positive check runs after the insert, when
the automatic ``id`` is already assigned. On PostgreSQL an insert that
resolves a conflicting ``id`` by updating fires the update trigger. Both tiers reach
SQLAlchemy as ``IntegrityError``. A later migration that rebuilds this table in SQLite
batch mode must recreate the four SQLite triggers, because the rebuild drops them.

Data loss on downgrade: ``downgrade`` drops the triggers, then the table with every
audit row in it. Use it only in development and tests; in production, never downgrade
past this revision once any caller has written to the table.

Revision ID: bf7c320e6b58
Revises: 01a3ae43a139
Create Date: 2026-12-04 08:21:52.295802
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "bf7c320e6b58"
down_revision: str | Sequence[str] | None = "01a3ae43a139"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "audit_events"

ACTOR_MATCHES_ROLE = (
    "(actor_user_id IS NULL AND actor_role = 'system')"
    " OR (actor_user_id IS NOT NULL AND actor_role <> 'system')"
)

POSTGRES_UPGRADE = (
    "CREATE FUNCTION audit_events_reject_change() RETURNS trigger"
    " LANGUAGE plpgsql AS $$"
    " BEGIN"
    " RAISE EXCEPTION 'audit_events is append-only'"
    " USING ERRCODE = 'restrict_violation';"
    " END;"
    " $$",
    "CREATE TRIGGER audit_events_reject_update_delete"
    " BEFORE UPDATE OR DELETE ON audit_events"
    " FOR EACH ROW EXECUTE FUNCTION audit_events_reject_change()",
    "CREATE TRIGGER audit_events_reject_truncate"
    " BEFORE TRUNCATE ON audit_events"
    " FOR EACH STATEMENT EXECUTE FUNCTION audit_events_reject_change()",
)

POSTGRES_DOWNGRADE = (
    "DROP TRIGGER audit_events_reject_truncate ON audit_events",
    "DROP TRIGGER audit_events_reject_update_delete ON audit_events",
    "DROP FUNCTION audit_events_reject_change()",
)

SQLITE_UPGRADE = (
    "CREATE TRIGGER audit_events_reject_id_reuse BEFORE INSERT ON audit_events"
    " WHEN NEW.id > 0 AND EXISTS (SELECT 1 FROM audit_events WHERE id = NEW.id)"
    " BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END",
    "CREATE TRIGGER audit_events_reject_non_positive_id AFTER INSERT ON audit_events"
    " WHEN NEW.id <= 0"
    " BEGIN SELECT RAISE(ABORT, 'audit_events ids are positive'); END",
    "CREATE TRIGGER audit_events_reject_update BEFORE UPDATE ON audit_events"
    " BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END",
    "CREATE TRIGGER audit_events_reject_delete BEFORE DELETE ON audit_events"
    " BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END",
)

SQLITE_DOWNGRADE = (
    "DROP TRIGGER audit_events_reject_delete",
    "DROP TRIGGER audit_events_reject_update",
    "DROP TRIGGER audit_events_reject_non_positive_id",
    "DROP TRIGGER audit_events_reject_id_reuse",
)


def _dialect() -> str:
    """Return ``postgresql`` or ``sqlite``; works online and with ``--sql``."""
    name = op.get_context().dialect.name
    if name not in {"postgresql", "sqlite"}:
        raise NotImplementedError(f"audit_events triggers are not written for {name}")
    return name


def upgrade() -> None:
    """Apply this revision: the table, its indexes, then the append-only triggers."""
    op.create_table(
        TABLE,
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            autoincrement=True,
            nullable=False,
            comment="Sequential record identifier; increases with every new row.",
        ),
        sa.Column(
            "actor_user_id",
            sa.Uuid(),
            nullable=True,
            comment="Account that made the change; NULL exactly when the system acted.",
        ),
        sa.Column(
            "actor_role",
            sa.String(length=32),
            nullable=False,
            comment="Actor's system role when the change was made, or 'system'; never updated.",
        ),
        sa.Column(
            "action",
            sa.String(length=64),
            nullable=False,
            comment="Registered action name, a namespaced verb such as member.deactivated.",
        ),
        sa.Column(
            "task_id",
            sa.Uuid(),
            nullable=True,
            comment="Task the change belongs to; NULL for events outside any task.",
        ),
        sa.Column(
            "target_type",
            sa.String(length=64),
            nullable=False,
            comment="Kind of object the change was made to, such as user.",
        ),
        sa.Column(
            "target_id",
            sa.String(length=64),
            nullable=False,
            comment="Identifier of the changed object; not a foreign key.",
        ),
        sa.Column(
            "payload_summary",
            sa.JSON(),
            nullable=False,
            comment=(
                "Registered fields only, shaped as changes and details; never passwords,"
                " tokens or answers."
            ),
        ),
        sa.Column(
            "request_id",
            sa.String(length=64),
            nullable=True,
            comment="Correlation ID of the API request; NULL for background and system events.",
        ),
        sa.Column(
            "occurred_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="Server time when the change was recorded (UTC).",
        ),
        sa.CheckConstraint(ACTOR_MATCHES_ROLE, name=op.f("ck_audit_events_actor_matches_role")),
        sa.ForeignKeyConstraint(
            ["actor_user_id"],
            ["users.id"],
            name=op.f("fk_audit_events_actor_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_audit_events")),
        comment="Append-only audit log of changes; rows are never updated or deleted.",
    )
    op.create_index(
        op.f("ix_audit_events_target_type"),
        TABLE,
        ["target_type", "target_id", "occurred_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_audit_events_task_id"), TABLE, ["task_id", "occurred_at"], unique=False
    )
    op.create_index(op.f("ix_audit_events_occurred_at"), TABLE, ["occurred_at"], unique=False)
    for statement in POSTGRES_UPGRADE if _dialect() == "postgresql" else SQLITE_UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    """Revert everything ``upgrade`` did: the triggers (and function) first, then the table."""
    for statement in POSTGRES_DOWNGRADE if _dialect() == "postgresql" else SQLITE_DOWNGRADE:
        op.execute(statement)
    op.drop_index(op.f("ix_audit_events_occurred_at"), table_name=TABLE)
    op.drop_index(op.f("ix_audit_events_task_id"), table_name=TABLE)
    op.drop_index(op.f("ix_audit_events_target_type"), table_name=TABLE)
    op.drop_table(TABLE)
