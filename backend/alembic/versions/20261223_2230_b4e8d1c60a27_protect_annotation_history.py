"""protect annotation history

Makes ``annotation_history_event`` ready for its first writer (data-table-dictionary §七;
annotation-history D5, D8). Three things change and nothing else:

- The CHECK ``ck_annotation_history_event_lead_time_pair`` goes. A start without a lead time
  now means "not measurable" and a row without both means that an earlier event of the same
  action holds them. The column comment of ``started_at`` on PostgreSQL, which named the
  pair, says so. ``ck_annotation_history_event_lead_time_nonnegative`` stays.
- ``ix_annotation_history_event_account_session_id`` is added, for the daily clearing of
  sign-in sessions and for the foreign key check when a session is deleted.
- Triggers refuse every ``UPDATE`` and ``DELETE``, and on PostgreSQL ``TRUNCATE``. SQLite
  also gets a ``BEFORE INSERT`` trigger: ``INSERT OR REPLACE`` removes the old row without
  firing a ``DELETE`` trigger, so an insert that reuses the ``id``, the slot and number or the
  hidden ``rowid`` of an existing event is refused. An insert that leaves the ``rowid`` to
  SQLite shows ``-1`` there and is not affected. All of them reach SQLAlchemy as
  ``IntegrityError`` with the text ``annotation_history_event is append-only``.

Raw DDL (backend-agent-rules B5, exception 2): no portable construct makes a trigger. Raw DML
(exception 3): the one ``DELETE`` matches no row and only makes the SQLite driver open the
transaction, as ``a7d3e5f1b208`` does, so that a failure here or in a revision below undoes
the DDL too. It changes nothing and can be repeated.

SQLite cannot drop or add a CHECK, so the table is rebuilt from the definition written out
below: a reflected table would lose constraints without a word. The rebuild drops the
triggers; they are created last, and any later revision that rebuilds this table on SQLite
must create them again. A run that was killed may leave the second table of the rebuild
behind. Each direction first clears that up: next to the real table it is a half-filled copy
and is dropped, without the real table it holds the only copy of the rows and gets its name
back. Then every step is done again, so both directions can simply be repeated.

Data loss: none. **The downgrade refuses to run** while an event has only one of
``started_at`` and ``lead_time_ms``, which the older CHECK rejects; it neither fills in values
nor deletes events, because that would rewrite history, and it checks before it changes
anything. Once people use the product the first unmeasured lead time appears soon, so treat
this revision as one that cannot be taken back: restore the backup from before the upgrade,
or stay on it. Below it nothing keeps history events from being changed or deleted.

Revision ID: b4e8d1c60a27
Revises: a7d3e5f1b208
Create Date: 2026-12-23 22:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b4e8d1c60a27"
down_revision: str | Sequence[str] | None = "a7d3e5f1b208"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "annotation_history_event"
LEFTOVER = f"_alembic_tmp_{TABLE}"
"""The name of the second table that Alembic's batch mode fills before it swaps the two."""

PAIR_CHECK = "ck_annotation_history_event_lead_time_pair"
SESSION_INDEX = "ix_annotation_history_event_account_session_id"
MESSAGE = f"{TABLE} is append-only"

STARTED_AT_COMMENT = (
    "When timing of the work started (UTC); NULL when an earlier event of the same action has it."
)
OLD_STARTED_AT_COMMENT = (
    "When timing of the work started (UTC); set with lead_time_ms or not at all."
)

ACTION_ALLOWED = (
    "action IN ('draft_saved', 'submitted', 'modified', 'accepted', 'bypassed', 'adjudicated', "
    "'exception_resolved', 'excluded')"
)

SNAPSHOT_FOR_ANSWER_CHANGES = (
    "action NOT IN ('submitted', 'modified', 'adjudicated') OR result_snapshot IS NOT NULL"
)

ONE_SOURCE_AT_MOST = (
    "(CASE WHEN annotation_record_id IS NULL THEN 0 ELSE 1 END) + (CASE WHEN review_revision_id IS "
    "NULL THEN 0 ELSE 1 END) + (CASE WHEN arbitration_vote_id IS NULL THEN 0 ELSE 1 END) + (CASE "
    "WHEN exception_resolution_id IS NULL THEN 0 ELSE 1 END) <= 1"
)

LEAD_TIME_PAIR = (
    "(started_at IS NULL AND lead_time_ms IS NULL) OR (started_at IS NOT NULL AND lead_time_ms IS "
    "NOT NULL)"
)

EVENT_NO_POSITIVE = "event_no >= 1"

LEAD_TIME_NONNEGATIVE = "lead_time_ms IS NULL OR lead_time_ms >= 0"

POSTGRES_UPGRADE = (
    f"CREATE FUNCTION {TABLE}_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$"
    f" BEGIN RAISE EXCEPTION '{MESSAGE}' USING ERRCODE = 'restrict_violation'; END; $$",
    f"CREATE TRIGGER {TABLE}_reject_update_delete BEFORE UPDATE OR DELETE ON {TABLE}"
    f" FOR EACH ROW EXECUTE FUNCTION {TABLE}_reject_change()",
    f"CREATE TRIGGER {TABLE}_reject_truncate BEFORE TRUNCATE ON {TABLE}"
    f" FOR EACH STATEMENT EXECUTE FUNCTION {TABLE}_reject_change()",
)

POSTGRES_DOWNGRADE = (
    f"DROP TRIGGER IF EXISTS {TABLE}_reject_truncate ON {TABLE}",
    f"DROP TRIGGER IF EXISTS {TABLE}_reject_update_delete ON {TABLE}",
    f"DROP FUNCTION IF EXISTS {TABLE}_reject_change()",
)

SQLITE_UPGRADE = (
    "CREATE TRIGGER annotation_history_event_reject_replace"
    " BEFORE INSERT ON annotation_history_event"
    " WHEN EXISTS (SELECT 1 FROM annotation_history_event e"
    " WHERE e.id = NEW.id OR e.rowid = NEW.rowid"
    " OR (e.run_id = NEW.run_id AND e.assignment_id = NEW.assignment_id"
    " AND e.event_no = NEW.event_no))"
    " BEGIN SELECT RAISE(ABORT, 'annotation_history_event is append-only'); END",
    f"CREATE TRIGGER {TABLE}_reject_update BEFORE UPDATE ON {TABLE}"
    f" BEGIN SELECT RAISE(ABORT, '{MESSAGE}'); END",
    f"CREATE TRIGGER {TABLE}_reject_delete BEFORE DELETE ON {TABLE}"
    f" BEGIN SELECT RAISE(ABORT, '{MESSAGE}'); END",
)

SQLITE_DOWNGRADE = tuple(
    f"DROP TRIGGER IF EXISTS {TABLE}_reject_{event}" for event in ("delete", "update", "replace")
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


def _history_table(*pair: sa.CheckConstraint) -> sa.Table:
    """Return the whole table as SQLite stores it, with ``pair`` among its CHECKs.

    SQLite keeps no comments, so none are repeated here.
    """
    table = sa.Table(
        TABLE,
        sa.MetaData(),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("task_id", sa.Uuid(), nullable=False),
        sa.Column("run_id", sa.Uuid(), nullable=False),
        sa.Column("assignment_id", sa.Uuid(), nullable=False),
        sa.Column("event_no", sa.Integer(), nullable=False),
        sa.Column("actor_membership_id", sa.Uuid(), nullable=False),
        sa.Column("actor_task_role", sa.String(length=24), nullable=False),
        sa.Column("account_session_id", sa.Uuid(), nullable=True),
        sa.Column("action", sa.String(length=24), nullable=False),
        sa.Column("output_key", sa.String(length=120), nullable=True),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("result_snapshot", sa.JSON(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("lead_time_ms", sa.Integer(), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("annotation_record_id", sa.Uuid(), nullable=True),
        sa.Column("review_revision_id", sa.Uuid(), nullable=True),
        sa.Column("arbitration_vote_id", sa.Uuid(), nullable=True),
        sa.Column("exception_resolution_id", sa.Uuid(), nullable=True),
        sa.CheckConstraint(ACTION_ALLOWED, name=op.f("ck_annotation_history_event_action_allowed")),
        sa.CheckConstraint(
            SNAPSHOT_FOR_ANSWER_CHANGES,
            name=op.f("ck_annotation_history_event_snapshot_for_answer_changes"),
        ),
        sa.CheckConstraint(
            ONE_SOURCE_AT_MOST, name=op.f("ck_annotation_history_event_one_source_at_most")
        ),
        *pair,
        sa.CheckConstraint(
            EVENT_NO_POSITIVE, name=op.f("ck_annotation_history_event_event_no_positive")
        ),
        sa.CheckConstraint(
            LEAD_TIME_NONNEGATIVE, name=op.f("ck_annotation_history_event_lead_time_nonnegative")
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
    )
    sa.Index("ix_annotation_history_event_occurred_at", table.c.occurred_at)
    return table


def _pair_check() -> sa.CheckConstraint:
    return sa.CheckConstraint(LEAD_TIME_PAIR, name=op.f(PAIR_CHECK))


def _rebuild_on_sqlite(*pair: sa.CheckConstraint) -> None:
    """Copy the events into a new table that has exactly the constraints written above."""
    with op.batch_alter_table(TABLE, copy_from=_history_table(*pair), recreate="always"):
        pass


def _start_on_sqlite() -> None:
    """Clear up after a run that was killed, then make everything below one transaction."""
    tables = sa.inspect(op.get_bind()).get_table_names()
    if LEFTOVER in tables:
        if TABLE in tables:
            op.drop_table(LEFTOVER)
        else:
            op.rename_table(LEFTOVER, TABLE)
    op.execute("DELETE FROM annotation_history_event WHERE 1 = 0")


def _stop_when_an_event_is_unpaired() -> None:
    """Raise when an event has only one of the two values the older CHECK wants together."""
    events = sa.table(TABLE, sa.column("started_at"), sa.column("lead_time_ms"))
    unpaired = events.c.started_at.is_(None) != events.c.lead_time_ms.is_(None)
    count = op.get_bind().scalar(sa.select(sa.func.count()).select_from(events).where(unpaired))
    if count:
        raise RuntimeError(
            f"{count} event(s) of {TABLE} have only one of started_at and lead_time_ms; "
            f"downgrade of revision {revision} would have to change or delete them, and history "
            "is never rewritten. Restore the backup taken before the upgrade, or stay on the "
            "current revision."
        )


def upgrade() -> None:
    """Drop the pair CHECK, index the session and make the table append-only."""
    on_sqlite = _is_sqlite()
    if on_sqlite:
        _start_on_sqlite()
        _rebuild_on_sqlite()
    else:
        op.drop_constraint(op.f(PAIR_CHECK), TABLE, type_="check")
        op.alter_column(
            TABLE,
            "started_at",
            existing_type=sa.DateTime(timezone=True),
            existing_nullable=True,
            comment=STARTED_AT_COMMENT,
        )
    op.create_index(SESSION_INDEX, TABLE, ["account_session_id"], if_not_exists=True)
    for statement in SQLITE_UPGRADE if on_sqlite else POSTGRES_UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    """Take the three things back, unless an event does not fit the older CHECK."""
    on_sqlite = _is_sqlite()
    if on_sqlite:
        _start_on_sqlite()
    _stop_when_an_event_is_unpaired()
    for statement in SQLITE_DOWNGRADE if on_sqlite else POSTGRES_DOWNGRADE:
        op.execute(statement)
    op.drop_index(SESSION_INDEX, table_name=TABLE, if_exists=True)
    if on_sqlite:
        _rebuild_on_sqlite(_pair_check())
        return
    op.create_check_constraint(op.f(PAIR_CHECK), TABLE, LEAD_TIME_PAIR)
    op.alter_column(
        TABLE,
        "started_at",
        existing_type=sa.DateTime(timezone=True),
        existing_nullable=True,
        comment=OLD_STARTED_AT_COMMENT,
    )
