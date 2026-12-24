"""add review units

Creates the three tables a review is kept in (data-table-dictionary §七;
annotation-review-assignment D1, D8, D9) and shares out what was submitted before:

- ``annotation_review_unit``: one row per submitted slot, with its item, the reviewer it belongs to,
  how often a review was sent and when it was finalized.
- ``annotation_review_draft``: a reviewer's unsent decisions; one valid draft per reviewer and unit.
- ``annotation_review_submission_revision``: every review sent, append-only. Triggers refuse every
  ``UPDATE`` and ``DELETE``, and on PostgreSQL ``TRUNCATE``. SQLite also gets a ``BEFORE INSERT``
  trigger, because ``INSERT OR REPLACE`` removes the old row without firing a ``DELETE`` trigger:
  an insert that reuses the ``id``, the unit and version or the hidden ``rowid`` of an existing
  review is refused. All of them reach SQLAlchemy as ``IntegrityError`` with the text
  ``annotation_review_submission_revision is append-only``.

Then data (exception 3 of backend-agent-rules B5), at most one row per submitted record and one per
reviewer who joined late:

1. In a task that has left draft and whose cycle is open, active reviewers who joined after the
   cycle began and are not on the roster are put at its end, not as arbiters.
2. Every submitted record gets a unit without a reviewer.
3. The units of a run in progress are handed out in turn to the reviewers who can take work, 500
   turns at a time; the turns are numbered in a temporary table, so no run is loaded whole. Units
   of earlier rounds and cycles keep no reviewer. Nobody is notified.

It can be run again: a failure undoes it whole. There is no way to undo step 1 on its own, because
nothing tells those entries apart later; leaving them does no harm. A downgrade drops the units,
and another upgrade hands them out again, possibly to others.

Raw SQL (exception 2): no portable construct makes a trigger, or lets PostgreSQL count the rows
this transaction has just written (``ANALYZE``).

SQLite: a run that was killed may leave some of the tables behind while the database still names
the revision below. The upgrade clears them first, since no program has used them yet; should a
review be in them all the same, it stops. The ``DELETE`` that matches no row makes the SQLite
driver open the transaction, as ``b4e8d1c60a27`` does, so that a failure undoes the DDL too
(exception 3; it changes nothing and can be repeated). The downgrade skips what is gone already.
So both directions can simply be run again. On PostgreSQL a failure undoes everything.

Data loss: none on upgrade. **The downgrade refuses to run** once a unit was reviewed or a review
is stored: restore the backup from before the upgrade, or stay on this revision. Before that it
loses the units, who has them and the drafts. **Stop the old service before upgrading**: a
submission it takes afterwards has no unit, and its task can then never be completed.

Revision ID: e5a8c1d74f20
Revises: c3f1a9d07e52
Create Date: 2026-12-24 15:00:00.000000
"""

import uuid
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

BATCH = 500
"""How many turns are handed out at a time."""

HAND_OUT = "review_hand_out"
TURNS = sa.table(HAND_OUT, sa.column("assignment_id", sa.Uuid()), sa.column("turn", sa.Integer()))
"""Whose turn each unit of one run is; a temporary table that is gone before the next run."""

TASK = sa.table(
    "task",
    sa.column("id", sa.Uuid()),
    sa.column("status"),
    sa.column("current_run_cycle_id", sa.Uuid()),
)
CYCLE = sa.table(
    "task_run_cycle", sa.column("id", sa.Uuid()), sa.column("opened_at"), sa.column("closed_at")
)
ROUND = sa.table(
    "task_trial_round",
    sa.column("id", sa.Uuid()),
    sa.column("task_run_cycle_id", sa.Uuid()),
    sa.column("round_no", sa.Integer()),
)
RUN = sa.table(
    "task_run",
    sa.column("id", sa.Uuid()),
    sa.column("task_id", sa.Uuid()),
    sa.column("task_run_cycle_id", sa.Uuid()),
    sa.column("trial_round_id", sa.Uuid()),
    sa.column("run_type", sa.String()),
)
ITEM = sa.table(
    "task_run_item",
    sa.column("task_run_id", sa.Uuid()),
    sa.column("dataset_item_id", sa.Uuid()),
    sa.column("list_position"),
)
SLOT = sa.table(
    "task_annotation_assignment",
    sa.column("id", sa.Uuid()),
    sa.column("task_run_id", sa.Uuid()),
    sa.column("dataset_item_id", sa.Uuid()),
    sa.column("slot_no"),
)
RECORD = sa.table(
    "annotation_record",
    sa.column("assignment_id", sa.Uuid()),
    sa.column("task_id", sa.Uuid()),
    sa.column("run_id", sa.Uuid()),
    sa.column("status"),
    sa.column("submitted_at"),
)
MEMBERSHIP = sa.table(
    "task_membership",
    sa.column("id", sa.Uuid()),
    sa.column("task_id", sa.Uuid()),
    sa.column("user_id", sa.Uuid()),
    sa.column("task_role"),
    sa.column("membership_status"),
    sa.column("created_at"),
)
ROSTER = sa.table(
    "task_reviewer_roster_member",
    sa.column("task_id", sa.Uuid()),
    sa.column("reviewer_membership_id", sa.Uuid()),
    sa.column("can_arbitrate", sa.Boolean()),
    sa.column("sort_order", sa.Integer()),
)
USER = sa.table(
    "users",
    sa.column("id", sa.Uuid()),
    sa.column("is_active", sa.Boolean()),
    sa.column("anonymized_at"),
)
UNITS = sa.table(
    UNIT,
    sa.column("assignment_id", sa.Uuid()),
    sa.column("task_id", sa.Uuid()),
    sa.column("run_id", sa.Uuid()),
    sa.column("dataset_item_id", sa.Uuid()),
    sa.column("reviewer_membership_id", sa.Uuid()),
    sa.column("review_version", sa.Integer()),
)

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


def _count(name: str, *conditions: sa.ColumnElement[bool]) -> int:
    """Return how many rows of a table meet the conditions; a table that is gone has none."""
    if name not in sa.inspect(op.get_bind()).get_table_names():
        return 0
    query = sa.select(sa.func.count()).select_from(sa.table(name)).where(*conditions)
    return op.get_bind().scalar(query) or 0


def _stop_when_a_review_was_sent() -> None:
    """Raise when a unit was reviewed or a review is stored: dropping them would destroy it.

    Both are asked. A stored review counts although its unit was never told of it.
    """
    reviewed = _count(UNIT, sa.column("review_version") > 0)
    stored = _count(REVISION_TABLE)
    if reviewed or stored:
        raise RuntimeError(
            f"{reviewed} review unit(s) were reviewed already and {stored} review(s) are stored; "
            f"taking back revision {revision} would destroy them. Restore the backup taken before "
            "the upgrade, or stay on the current revision."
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
            "dataset_item_id",
            sa.Uuid(),
            nullable=False,
            comment="Item of the slot, copied from it when the unit is added; never changes.",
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
        "ix_annotation_review_unit_run_reviewer_version_item",
        UNIT,
        ["run_id", "reviewer_membership_id", "review_version", "dataset_item_id"],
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


def _fill_the_roster(bind: sa.Connection) -> None:
    """Put reviewers who joined since the open cycle began at the end of their task's roster.

    Whoever joins once a task has left draft is put there by the application from now on.
    """
    on_roster = sa.exists().where(
        ROSTER.c.task_id == MEMBERSHIP.c.task_id,
        ROSTER.c.reviewer_membership_id == MEMBERSHIP.c.id,
    )
    joined = (
        sa.select(MEMBERSHIP.c.task_id, MEMBERSHIP.c.id)
        .join(TASK, TASK.c.id == MEMBERSHIP.c.task_id)
        .join(CYCLE, CYCLE.c.id == TASK.c.current_run_cycle_id)
        .where(
            TASK.c.status != "draft",
            CYCLE.c.closed_at.is_(None),
            MEMBERSHIP.c.task_role == "reviewer",
            MEMBERSHIP.c.membership_status == "active",
            MEMBERSHIP.c.created_at > CYCLE.c.opened_at,
            ~on_roster,
        )
        .order_by(MEMBERSHIP.c.task_id, MEMBERSHIP.c.created_at, MEMBERSHIP.c.id)
    )
    for task_id, membership_id in bind.execute(joined).all():
        last = sa.select(sa.func.max(ROSTER.c.sort_order)).where(ROSTER.c.task_id == task_id)
        position = bind.scalar(last)
        bind.execute(
            sa.insert(ROSTER).values(
                task_id=task_id,
                reviewer_membership_id=membership_id,
                can_arbitrate=False,
                sort_order=0 if position is None else position + 1,
            )
        )


def _add_the_units(bind: sa.Connection) -> None:
    """Add one unit, without a reviewer, for every submitted record."""
    submitted = (
        sa.select(
            RECORD.c.assignment_id,
            RECORD.c.task_id,
            RECORD.c.run_id,
            SLOT.c.dataset_item_id,
            sa.literal(0, sa.Integer()),
        )
        .join(SLOT, SLOT.c.id == RECORD.c.assignment_id)
        .where(RECORD.c.status == "submitted")
    )
    columns = ["assignment_id", "task_id", "run_id", "dataset_item_id", "review_version"]
    bind.execute(sa.insert(UNITS).from_select(columns, submitted))


def _running_runs(bind: sa.Connection) -> Sequence[sa.Row[tuple[uuid.UUID, uuid.UUID, bool]]]:
    """Return the run in progress of every task that has one, and whether it is a dry run."""
    rounds = ROUND.alias("rounds")
    latest = (
        sa.select(sa.func.max(rounds.c.round_no))
        .where(rounds.c.task_run_cycle_id == TASK.c.current_run_cycle_id)
        .correlate(TASK)
        .scalar_subquery()
    )
    is_dry = RUN.c.run_type == "dry_run"
    query = (
        sa.select(RUN.c.id, RUN.c.task_id, is_dry)
        .join(TASK, TASK.c.current_run_cycle_id == RUN.c.task_run_cycle_id)
        .outerjoin(ROUND, ROUND.c.id == RUN.c.trial_round_id)
        .where(
            sa.or_(
                sa.and_(TASK.c.status == "official_run_in_progress", ~is_dry),
                sa.and_(TASK.c.status == "dry_run_in_progress", is_dry, ROUND.c.round_no == latest),
            )
        )
    )
    return bind.execute(query).all()


def _reviewers(bind: sa.Connection, task_id: uuid.UUID) -> list[uuid.UUID]:
    """Return who can take reviews in the task, in roster order: no arbiter, usable account."""
    query = (
        sa.select(MEMBERSHIP.c.id)
        .join(
            ROSTER,
            sa.and_(
                ROSTER.c.task_id == MEMBERSHIP.c.task_id,
                ROSTER.c.reviewer_membership_id == MEMBERSHIP.c.id,
            ),
        )
        .join(USER, USER.c.id == MEMBERSHIP.c.user_id)
        .where(
            MEMBERSHIP.c.task_id == task_id,
            MEMBERSHIP.c.task_role == "reviewer",
            MEMBERSHIP.c.membership_status == "active",
            ROSTER.c.can_arbitrate.is_(False),
            USER.c.is_active.is_(True),
            USER.c.anonymized_at.is_(None),
        )
        .order_by(ROSTER.c.sort_order, MEMBERSHIP.c.created_at, MEMBERSHIP.c.id)
    )
    return list(bind.scalars(query))


def _turns(run_id: uuid.UUID, *, is_dry: bool) -> sa.Select[tuple[uuid.UUID, int]]:
    """Return every submitted slot of a run with its turn, from 0, by the first submission.

    In a dry run all slots of an item have the same turn, that of the item's first submission.
    """
    submitted = (
        sa.select(
            SLOT.c.id.label("slot_id"),
            SLOT.c.dataset_item_id.label("item_id"),
            SLOT.c.slot_no,
            ITEM.c.list_position,
            RECORD.c.submitted_at,
        )
        .join(RECORD, RECORD.c.assignment_id == SLOT.c.id)
        .join(
            ITEM,
            sa.and_(
                ITEM.c.task_run_id == SLOT.c.task_run_id,
                ITEM.c.dataset_item_id == SLOT.c.dataset_item_id,
            ),
        )
        .where(RECORD.c.run_id == run_id, RECORD.c.status == "submitted")
        .cte("submitted")
    )
    row = submitted.c
    if not is_dry:
        order = (row.submitted_at, row.list_position, row.slot_no)
        return sa.select(row.slot_id, sa.func.row_number().over(order_by=order) - 1)
    first = sa.func.min(row.submitted_at)
    items = (
        sa.select(
            row.item_id,
            (sa.func.row_number().over(order_by=(first, row.list_position)) - 1).label("turn"),
        )
        .group_by(row.item_id, row.list_position)
        .subquery()
    )
    return sa.select(row.slot_id, items.c.turn).join(items, items.c.item_id == row.item_id)


def _hand_out(bind: sa.Connection) -> None:
    """Hand the units of the runs in progress out in turn, in the order of their submission.

    Nobody has any yet, so taking turns is what giving to whoever has the least comes to. In a
    dry run the units of one item go to one reviewer. The turns are numbered once, in a temporary
    table, and handed out in portions by their number; no row of a run comes back from it.
    """
    for run_id, task_id, is_dry in _running_runs(bind):
        reviewers = _reviewers(bind, task_id)
        if not reviewers:
            continue
        op.create_table(
            HAND_OUT,
            sa.Column("assignment_id", sa.Uuid(), primary_key=True),
            sa.Column("turn", sa.Integer(), nullable=False),
            prefixes=["TEMPORARY"],
        )
        op.create_index("ix_review_hand_out_turn", HAND_OUT, ["turn"])
        columns = ["assignment_id", "turn"]
        bind.execute(sa.insert(TURNS).from_select(columns, _turns(run_id, is_dry=bool(is_dry))))
        if not _is_sqlite():
            op.execute(f"ANALYZE {HAND_OUT}")
        last = bind.scalar(sa.select(sa.func.max(TURNS.c.turn)))
        for start in range(0, 0 if last is None else last + 1, BATCH):
            for place, reviewer in enumerate(reviewers):
                share = sa.select(TURNS.c.assignment_id).where(
                    TURNS.c.turn >= start,
                    TURNS.c.turn < start + BATCH,
                    TURNS.c.turn % len(reviewers) == place,
                )
                bind.execute(
                    sa.update(UNITS)
                    .where(UNITS.c.assignment_id.in_(share))
                    .values(reviewer_membership_id=reviewer)
                )
        op.drop_table(HAND_OUT)


def upgrade() -> None:
    """Create the three tables, protect the reviews, and share out what was submitted."""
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
    bind = op.get_bind()
    _fill_the_roster(bind)
    _add_the_units(bind)
    if not on_sqlite:
        # Nothing is known of rows written in this transaction, and a plan for an empty table
        # goes through all of them for every portion.
        op.execute(f"ANALYZE {UNIT}")
    _hand_out(bind)


def downgrade() -> None:
    """Drop the three tables, unless a review was sent."""
    if _is_sqlite():
        _start_on_sqlite()
    _stop_when_a_review_was_sent()
    _drop_tables()
    if not _is_sqlite():
        op.execute(f"DROP FUNCTION IF EXISTS {REVISION_TABLE}_reject_change()")
