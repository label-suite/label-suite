"""add exception resolutions

Creates ``annotation_exception_resolution`` (final-exceptions D2; data-table-dictionary §七): how
the project leader resolved the disputed items an arbiter took neither side of. It is one empty
table with its index and triggers; no other table changes and nothing is filled in, because nobody
could resolve one before.

Triggers refuse every ``UPDATE`` and ``DELETE``, and on PostgreSQL ``TRUNCATE``. SQLite also gets a
``BEFORE INSERT`` trigger, because ``INSERT OR REPLACE`` removes the old row without firing a
``DELETE`` trigger. All of them reach SQLAlchemy as ``IntegrityError``. They are raw DDL
(backend-agent-rules B5, exception 2): no portable construct makes a trigger.

The service may go on during the upgrade. PostgreSQL holds the tables the foreign keys point at
against writes only while the empty table is made. An older version of the program knows nothing of
this table and writes nothing that contradicts it: a unit that was ruled on is neither ruled on nor
reviewed again.

Everything is one transaction on both databases. On SQLite a statement that changes no row makes
the driver open it before the first DDL. A failure or a killed process leaves the old schema whole,
and the step can simply be run again.

Data loss: none on upgrade. **The downgrade refuses to run**, before it changes anything, while a
resolution is stored. On PostgreSQL it takes the table for itself before it looks (raw SQL,
exception 1: SQLAlchemy has no construct for it), so that none is written in between; SQLite has
one writer at a time anyway.

Revision ID: a3f6d08b27c1
Revises: c4a7e19d5b83
Create Date: 2026-12-30 20:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a3f6d08b27c1"
down_revision: str | Sequence[str] | None = "c4a7e19d5b83"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "annotation_exception_resolution"
MESSAGE = f"{TABLE} is append-only"

POSTGRES_TRIGGERS = (
    f"CREATE FUNCTION {TABLE}_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$"
    f" BEGIN RAISE EXCEPTION '{MESSAGE}' USING ERRCODE = 'restrict_violation'; END; $$",
    f"CREATE TRIGGER {TABLE}_reject_update_delete BEFORE UPDATE OR DELETE ON {TABLE}"
    f" FOR EACH ROW EXECUTE FUNCTION {TABLE}_reject_change()",
    f"CREATE TRIGGER {TABLE}_reject_truncate BEFORE TRUNCATE ON {TABLE}"
    f" FOR EACH STATEMENT EXECUTE FUNCTION {TABLE}_reject_change()",
)

SQLITE_TRIGGERS = (
    "CREATE TRIGGER annotation_exception_resolution_reject_replace"
    " BEFORE INSERT ON annotation_exception_resolution"
    " WHEN EXISTS (SELECT 1 FROM annotation_exception_resolution r"
    " WHERE r.id = NEW.id OR r.rowid = NEW.rowid"
    " OR (r.assignment_id = NEW.assignment_id AND r.batch_no = NEW.batch_no"
    " AND r.vote_id = NEW.vote_id))"
    " BEGIN SELECT RAISE(ABORT, 'annotation_exception_resolution is append-only'); END",
    f"CREATE TRIGGER {TABLE}_reject_update BEFORE UPDATE ON {TABLE}"
    f" BEGIN SELECT RAISE(ABORT, '{MESSAGE}'); END",
    f"CREATE TRIGGER {TABLE}_reject_delete BEFORE DELETE ON {TABLE}"
    f" BEGIN SELECT RAISE(ABORT, '{MESSAGE}'); END",
)


def _is_sqlite() -> bool:
    """Return which of the two supported tiers this is.

    Raises:
        NotImplementedError: Another database; its triggers are not written.
    """
    name = op.get_context().dialect.name
    if name not in {"postgresql", "sqlite"}:
        raise NotImplementedError(f"{TABLE} triggers are not written for {name}")
    return name == "sqlite"


def _start_transaction() -> None:
    """Send a write that changes no row, because the SQLite driver opens none before a DDL."""
    unit = sa.table("annotation_review_unit", sa.column("review_version", sa.Integer()))
    op.execute(sa.update(unit).where(sa.false()).values(review_version=unit.c.review_version))


def _stop_when_something_was_resolved() -> None:
    count = sa.select(sa.func.count()).select_from(sa.table(TABLE))
    stored = op.get_bind().execute(count).scalar_one()
    if stored:
        raise RuntimeError(
            f"{stored} resolved exception(s) are stored, which the revision below cannot hold; "
            "nothing was changed. Restore the backup taken before the upgrade, or stay on the "
            "current revision."
        )


def _create_table() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", sa.Uuid(), nullable=False, comment="Resolution identifier."),
        sa.Column("task_id", sa.Uuid(), nullable=False, comment="Task of the unit."),
        sa.Column("run_id", sa.Uuid(), nullable=False, comment="Run of the unit."),
        sa.Column(
            "assignment_id", sa.Uuid(), nullable=False, comment="Review unit the item is of."
        ),
        sa.Column(
            "vote_id",
            sa.Uuid(),
            nullable=False,
            comment="The ruling on the item; its output type and key are those of the item.",
        ),
        sa.Column(
            "batch_no",
            sa.Integer(),
            nullable=False,
            comment="Which confirmation of the unit this is; starts at 1, the greatest holds.",
        ),
        sa.Column(
            "action",
            sa.String(length=16),
            nullable=False,
            comment="What was decided: annotator, reviewer, custom or exclude.",
        ),
        sa.Column(
            "reason",
            sa.Text(),
            nullable=False,
            comment="Reason given for it; empty when none, always written.",
        ),
        sa.Column(
            "custom_answer",
            sa.JSON(none_as_null=True),
            nullable=True,
            comment="Answer the leader wrote; only for custom, in the row of the item he opened.",
        ),
        sa.Column(
            "request_digest",
            sa.CHAR(length=64),
            nullable=False,
            comment="SHA-256 of the request without its times; finds one that is sent again.",
        ),
        sa.Column(
            "resolved_by_membership_id",
            sa.Uuid(),
            nullable=False,
            comment="Membership that confirmed; a membership of the same task.",
        ),
        sa.Column(
            "resolved_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When it was confirmed (UTC).",
        ),
        sa.CheckConstraint(
            "batch_no >= 1", name=op.f("ck_annotation_exception_resolution_batch_no_positive")
        ),
        sa.CheckConstraint(
            "action IN ('annotator', 'reviewer', 'custom', 'exclude')",
            name=op.f("ck_annotation_exception_resolution_action_allowed"),
        ),
        sa.CheckConstraint(
            "custom_answer IS NULL OR action = 'custom'",
            name=op.f("ck_annotation_exception_resolution_custom_answer_only"),
        ),
        sa.ForeignKeyConstraint(
            ["assignment_id"],
            ["annotation_review_unit.assignment_id"],
            name="fk_annotation_exception_resolution_unit",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["vote_id"],
            ["annotation_arbitration_vote.id"],
            name="fk_annotation_exception_resolution_vote",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "resolved_by_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_annotation_exception_resolution_resolved_by_membership",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_annotation_exception_resolution")),
        sa.UniqueConstraint(
            "assignment_id",
            "batch_no",
            "vote_id",
            name="uq_annotation_exception_resolution_unit_batch_vote",
        ),
        comment="Append-only resolutions of items no arbiter took a side of.",
    )
    op.create_index("ix_annotation_exception_resolution_run_vote", TABLE, ["run_id", "vote_id"])


def upgrade() -> None:
    """Create the table and protect its rows."""
    on_sqlite = _is_sqlite()
    if on_sqlite:
        _start_transaction()
    _create_table()
    for statement in SQLITE_TRIGGERS if on_sqlite else POSTGRES_TRIGGERS:
        op.execute(statement)


def downgrade() -> None:
    """Drop the table, unless something was resolved."""
    on_sqlite = _is_sqlite()
    if on_sqlite:
        _start_transaction()
    else:
        op.execute(f"LOCK TABLE {TABLE} IN ACCESS EXCLUSIVE MODE")
    _stop_when_something_was_resolved()
    op.drop_table(TABLE)
    if not on_sqlite:
        op.execute(f"DROP FUNCTION {TABLE}_reject_change()")
