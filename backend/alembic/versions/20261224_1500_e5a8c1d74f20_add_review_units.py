"""add review units

Creates the three tables a review is kept in (data-table-dictionary §七;
annotation-review-assignment D1, D8, D9) and nothing else about the structure:

- ``annotation_review_unit``: one row per submitted slot, with the reviewer it belongs to, how
  often a review was sent and when it was finalized.
- ``annotation_review_draft``: a reviewer's unsent decisions; one valid draft per reviewer and unit.
- ``annotation_review_submission_revision``: every review sent, append-only. Triggers refuse every
  ``UPDATE`` and ``DELETE``, and on PostgreSQL ``TRUNCATE``. SQLite also gets a ``BEFORE INSERT``
  trigger, because ``INSERT OR REPLACE`` removes the old row without firing a ``DELETE`` trigger:
  an insert that reuses the ``id``, the unit and version or the hidden ``rowid`` of an existing
  review is refused. All of them reach SQLAlchemy as ``IntegrityError`` with the text
  ``annotation_review_submission_revision is append-only``.

Raw DDL (backend-agent-rules B5, exception 2): no portable construct makes a trigger.

SQLite: a run that was killed may leave some of the tables behind while the database still names
the revision below. The upgrade clears them first, since no program has used them yet; should a
unit in them have been reviewed all the same, it stops. The ``DELETE`` that matches no row makes
the SQLite driver open the transaction, as ``b4e8d1c60a27`` does, so that a failure undoes the DDL
too (exception 3; it changes nothing and can be repeated). The downgrade skips what is gone
already. So both directions can simply be run again. On PostgreSQL a failure undoes everything.

Data loss: none on upgrade. **The downgrade refuses to run** once a review was sent: restore the
backup from before the upgrade, or stay on this revision. Before that it loses the units, who has
them and the drafts.

Revision ID: e5a8c1d74f20
Revises: c3f1a9d07e52
Create Date: 2026-12-24 15:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e5a8c1d74f20"
down_revision: str | Sequence[str] | None = "c3f1a9d07e52"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UNIT = "annotation_review_unit"
DRAFT = "annotation_review_draft"
REVISION_TABLE = "annotation_review_submission_revision"
TABLES = (REVISION_TABLE, DRAFT, UNIT)
"""The three tables, children first."""

MESSAGE = f"{REVISION_TABLE} is append-only"

POSTGRES_TRIGGERS = (
    f"CREATE FUNCTION {REVISION_TABLE}_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$"
    f" BEGIN RAISE EXCEPTION '{MESSAGE}' USING ERRCODE = 'restrict_violation'; END; $$",
    f"CREATE TRIGGER {REVISION_TABLE}_reject_update_delete"
    f" BEFORE UPDATE OR DELETE ON {REVISION_TABLE}"
    f" FOR EACH ROW EXECUTE FUNCTION {REVISION_TABLE}_reject_change()",
    f"CREATE TRIGGER {REVISION_TABLE}_reject_truncate BEFORE TRUNCATE ON {REVISION_TABLE}"
    f" FOR EACH STATEMENT EXECUTE FUNCTION {REVISION_TABLE}_reject_change()",
)

SQLITE_TRIGGERS = (
    "CREATE TRIGGER annotation_review_submission_revision_reject_replace"
    " BEFORE INSERT ON annotation_review_submission_revision"
    " WHEN EXISTS (SELECT 1 FROM annotation_review_submission_revision r"
    " WHERE r.id = NEW.id OR r.rowid = NEW.rowid"
    " OR (r.assignment_id = NEW.assignment_id AND r.version = NEW.version))"
    " BEGIN SELECT RAISE(ABORT, 'annotation_review_submission_revision is append-only'); END",
    f"CREATE TRIGGER {REVISION_TABLE}_reject_update BEFORE UPDATE ON {REVISION_TABLE}"
    f" BEGIN SELECT RAISE(ABORT, '{MESSAGE}'); END",
    f"CREATE TRIGGER {REVISION_TABLE}_reject_delete BEFORE DELETE ON {REVISION_TABLE}"
    f" BEGIN SELECT RAISE(ABORT, '{MESSAGE}'); END",
)


def _is_sqlite() -> bool:
    """Return which of the two supported tiers this is.

    Raises:
        NotImplementedError: Another database; its triggers are not written.
    """
    name = op.get_context().dialect.name
    if name not in {"postgresql", "sqlite"}:
        raise NotImplementedError(f"{REVISION_TABLE} triggers are not written for {name}")
    return name == "sqlite"


def _stop_when_a_review_was_sent() -> None:
    """Raise when a unit was reviewed: dropping the tables would destroy who decided what."""
    if UNIT not in sa.inspect(op.get_bind()).get_table_names():
        return
    units = sa.table(UNIT, sa.column("review_version"))
    query = sa.select(sa.func.count()).select_from(units).where(units.c.review_version > 0)
    count = op.get_bind().scalar(query)
    if count:
        raise RuntimeError(
            f"{count} review unit(s) were reviewed already; taking back revision {revision} would "
            "destroy those reviews. Restore the backup taken before the upgrade, or stay on the "
            "current revision."
        )


def _drop_tables() -> None:
    for name in TABLES:
        op.drop_table(name, if_exists=True)


def _start_on_sqlite() -> None:
    """Make everything below one transaction."""
    op.execute("DELETE FROM task_reviewer_roster_member WHERE 1 = 0")


def _create_unit_table() -> None:
    op.create_table(
        UNIT,
        sa.Column(
            "assignment_id",
            sa.Uuid(),
            nullable=False,
            comment="Annotation slot under review; one unit per slot.",
        ),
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
            "reviewer_membership_id",
            sa.Uuid(),
            nullable=True,
            comment="Reviewer membership the unit belongs to; NULL when nobody took it yet.",
        ),
        sa.Column(
            "review_version",
            sa.Integer(),
            nullable=False,
            comment="How often a review was sent; 0 means pending.",
        ),
        sa.Column(
            "reviewed_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the last review was sent (UTC); NULL before the first.",
        ),
        sa.Column(
            "settled_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the unit was finalized (UTC); written once, NULL until then.",
        ),
        sa.CheckConstraint(
            "review_version >= 0", name=op.f("ck_annotation_review_unit_review_version_nonnegative")
        ),
        sa.CheckConstraint(
            "review_version = 0 OR reviewer_membership_id IS NOT NULL",
            name=op.f("ck_annotation_review_unit_reviewed_has_reviewer"),
        ),
        sa.CheckConstraint(
            "(review_version = 0) = (reviewed_at IS NULL)",
            name=op.f("ck_annotation_review_unit_reviewed_has_time"),
        ),
        sa.CheckConstraint(
            "settled_at IS NULL OR review_version > 0",
            name=op.f("ck_annotation_review_unit_settled_was_reviewed"),
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "run_id", "assignment_id"],
            [
                "task_annotation_assignment.task_id",
                "task_annotation_assignment.task_run_id",
                "task_annotation_assignment.id",
            ],
            name="fk_annotation_review_unit_assignment",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "reviewer_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_annotation_review_unit_reviewer_membership",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("assignment_id", name=op.f("pk_annotation_review_unit")),
        comment="Review units: one per submitted slot, with its reviewer and how far it is.",
    )
    op.create_index(
        "ix_annotation_review_unit_run_reviewer_version",
        UNIT,
        ["run_id", "reviewer_membership_id", "review_version"],
    )


def _create_draft_table() -> None:
    op.create_table(
        DRAFT,
        sa.Column("id", sa.Uuid(), nullable=False, comment="Review draft identifier."),
        sa.Column("task_id", sa.Uuid(), nullable=False, comment="Task of the unit."),
        sa.Column("run_id", sa.Uuid(), nullable=False, comment="Run of the unit."),
        sa.Column(
            "assignment_id", sa.Uuid(), nullable=False, comment="Review unit the draft is about."
        ),
        sa.Column(
            "reviewer_membership_id",
            sa.Uuid(),
            nullable=False,
            comment="The only membership that may read or write the draft.",
        ),
        sa.Column(
            "decision_payload",
            sa.JSON(none_as_null=True),
            nullable=False,
            comment="Unsent decisions per output, each with a fingerprint of the answer it saw.",
        ),
        sa.Column(
            "version",
            sa.Integer(),
            nullable=False,
            comment="Optimistic lock version of the draft; starts at 1.",
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the draft was last saved (UTC).",
        ),
        sa.Column(
            "invalidated_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the draft ended (UTC); NULL while it can be restored.",
        ),
        sa.CheckConstraint(
            "version >= 1", name=op.f("ck_annotation_review_draft_version_positive")
        ),
        sa.ForeignKeyConstraint(
            ["assignment_id"],
            ["annotation_review_unit.assignment_id"],
            name="fk_annotation_review_draft_unit",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "reviewer_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_annotation_review_draft_reviewer_membership",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_annotation_review_draft")),
        comment="Decisions a reviewer has not sent; readable by that reviewer alone.",
    )
    op.create_index(
        "ix_annotation_review_draft_unit_reviewer_valid",
        DRAFT,
        ["assignment_id", "reviewer_membership_id"],
        unique=True,
        postgresql_where=sa.text("invalidated_at IS NULL"),
        sqlite_where=sa.text("invalidated_at IS NULL"),
    )


def _create_revision_table() -> None:
    op.create_table(
        REVISION_TABLE,
        sa.Column("id", sa.Uuid(), nullable=False, comment="Review revision identifier."),
        sa.Column(
            "assignment_id", sa.Uuid(), nullable=False, comment="Review unit that was reviewed."
        ),
        sa.Column(
            "version",
            sa.Integer(),
            nullable=False,
            comment="Which review of the unit this is; starts at 1.",
        ),
        sa.Column(
            "answer_version",
            sa.Integer(),
            nullable=False,
            comment="Version of the annotation record that was reviewed.",
        ),
        sa.Column(
            "decision_payload",
            sa.JSON(none_as_null=True),
            nullable=False,
            comment="Decisions, corrections and reasons of every output, as sent.",
        ),
        sa.Column(
            "submitted_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When this review was sent (UTC).",
        ),
        sa.CheckConstraint(
            "version >= 1", name=op.f("ck_annotation_review_submission_revision_version_positive")
        ),
        sa.CheckConstraint(
            "answer_version >= 1",
            name=op.f("ck_annotation_review_submission_revision_answer_version_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["assignment_id"],
            ["annotation_review_unit.assignment_id"],
            name="fk_annotation_review_submission_revision_unit",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_annotation_review_submission_revision")),
        sa.UniqueConstraint(
            "assignment_id",
            "version",
            name="uq_annotation_review_submission_revision_unit_version",
        ),
        comment="Append-only snapshots of every review sent, one per unit and version.",
    )


def upgrade() -> None:
    """Create the three tables and protect the reviews that were sent."""
    on_sqlite = _is_sqlite()
    if on_sqlite:
        _start_on_sqlite()
        _stop_when_a_review_was_sent()
        _drop_tables()
    _create_unit_table()
    _create_draft_table()
    _create_revision_table()
    for statement in SQLITE_TRIGGERS if on_sqlite else POSTGRES_TRIGGERS:
        op.execute(statement)


def downgrade() -> None:
    """Drop the three tables, unless a review was sent."""
    if _is_sqlite():
        _start_on_sqlite()
    _stop_when_a_review_was_sent()
    _drop_tables()
    if not _is_sqlite():
        op.execute(f"DROP FUNCTION IF EXISTS {REVISION_TABLE}_reject_change()")
