"""add rulings

Lets a unit in dispute be ruled on (annotation-arbitration D2, D6, D7; data-table-dictionary §七):

- ``annotation_arbitration_vote``: one row per unit and disputed item, append-only.
- ``annotation_final_answer``: the answer of a unit that a ruling settled, append-only.
- ``annotation_review_unit``: when and by whom the unit was ruled on, both or neither. A partial
  index finds the units somebody ruled on, which every reviewer's list asks for; without it each
  list goes through the whole run.
- ``annotation_review_submission_revision``: a trigger refuses a new review of a unit that was
  ruled on. An older version of the program knows no ruling and would let the reviewer change his
  review; it adds the review before it changes the unit, so its whole transaction is undone.
- ``annotation_history_event``: the CHECK on the snapshot no longer names ``adjudicated``. A ruling
  writes one event per item and keeps one snapshot per output type.

The triggers reach SQLAlchemy as ``IntegrityError``. On PostgreSQL the one on the reviews reads the
unit ``FOR SHARE``: a review that arrives while a ruling is not committed waits for it.

**PostgreSQL**: everything is one transaction, so every lock lasts to its end. The history, the
largest table, comes last: its exclusive lock lasts for the one look at its rows that a new CHECK
takes. ``NOT VALID`` with ``VALIDATE`` would not shorten that inside one transaction.

**SQLite** cannot add a table constraint. The history is rebuilt, triggers and indexes included, as
``b4e8d1c60a27`` did: no table points at it. ``annotation_review_unit`` cannot be, because drafts
and reviews point at it with RESTRICT and dropping the old table fails as soon as there is one. It
gets its two columns the ordinary way, and its stored definition is then edited, as ``b7e2c94d1a60``
did (raw SQL, backend-agent-rules B5, exception 1): two CHECKs and a foreign key that every stored
row meets, since both columns are NULL. At the end the whole database is looked at, with
``integrity_check`` and ``foreign_key_check``, and every table, index and trigger has to be there.
The first statement matches no row and only makes the driver open the transaction. A failure or a
killed process leaves the old schema whole, and the step can simply be run again.

The triggers are raw DDL (exception 2): no portable construct makes one.

Data loss: none on upgrade, and nothing is filled in: no unit was ruled on. **The downgrade refuses
to run**, before it changes anything, while there is a ruling, a final answer, a unit that was ruled
on or a ruling's event without a snapshot. Stop the service before either direction.

Revision ID: c4a7e19d5b83
Revises: 9c1e5b7a3d42
Create Date: 2026-12-30 09:00:00.000000
"""

from collections.abc import Collection, Mapping, Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c4a7e19d5b83"
down_revision: str | Sequence[str] | None = "9c1e5b7a3d42"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

VOTE = "annotation_arbitration_vote"
FINAL = "annotation_final_answer"
UNIT = "annotation_review_unit"
REVIEW = "annotation_review_submission_revision"
HISTORY = "annotation_history_event"

RULED_TOGETHER = "(ruled_at IS NULL) = (ruled_by_membership_id IS NULL)"
RULED_WAS_REVIEWED = "ruled_at IS NULL OR review_version > 0"
UNIT_CHECKS = {
    "ck_annotation_review_unit_ruled_together": RULED_TOGETHER,
    "ck_annotation_review_unit_ruled_was_reviewed": RULED_WAS_REVIEWED,
}
UNIT_KEY = "fk_annotation_review_unit_ruled_by_membership"
UNIT_COLUMNS = ("ruled_at", "ruled_by_membership_id")
UNIT_INDEX = "ix_annotation_review_unit_run_ruled_by"

UNIT_CONSTRAINTS = "".join(
    f", \n\tCONSTRAINT {name} CHECK ({condition})" for name, condition in UNIT_CHECKS.items()
) + (
    f", \n\tCONSTRAINT {UNIT_KEY} FOREIGN KEY(task_id, ruled_by_membership_id)"
    " REFERENCES task_membership (task_id, id) ON DELETE RESTRICT"
)
"""What the stored definition of the unit gets at its end on SQLite."""

SNAPSHOT_CHECK = "ck_annotation_history_event_snapshot_for_answer_changes"
OLD_SNAPSHOT = (
    "action NOT IN ('submitted', 'modified', 'adjudicated') OR result_snapshot IS NOT NULL"
)
NEW_SNAPSHOT = "action NOT IN ('submitted', 'modified') OR result_snapshot IS NOT NULL"
OLD_SNAPSHOT_COMMENT = (
    "Answer after the action, without source text or dataset fields; required when the action "
    "changes the answer."
)
NEW_SNAPSHOT_COMMENT = (
    "Answer after the action, without source text or dataset fields; always there for submitted "
    "and modified, once per output type of a ruling."
)

ACTION_ALLOWED = (
    "action IN ('draft_saved', 'submitted', 'modified', 'accepted', 'bypassed', 'adjudicated', "
    "'exception_resolved', 'excluded')"
)
ONE_SOURCE_AT_MOST = (
    "(CASE WHEN annotation_record_id IS NULL THEN 0 ELSE 1 END) + (CASE WHEN review_revision_id IS "
    "NULL THEN 0 ELSE 1 END) + (CASE WHEN arbitration_vote_id IS NULL THEN 0 ELSE 1 END) + (CASE "
    "WHEN exception_resolution_id IS NULL THEN 0 ELSE 1 END) <= 1"
)

RULED_MESSAGE = f"{UNIT} was ruled on"
REJECT_RULED = f"{REVIEW}_reject_ruled"

SQLITE_KEYS = {
    VOTE: "(r.assignment_id = NEW.assignment_id AND (r.item_no = NEW.item_no"
    " OR (r.output_key = NEW.output_key AND r.item_digest = NEW.item_digest)))",
    FINAL: "r.assignment_id = NEW.assignment_id",
}
"""When a row that is added stands in the place of another one, besides the ``rowid``."""


def _postgres_append_only(name: str) -> tuple[str, ...]:
    return (
        f"CREATE FUNCTION {name}_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$"
        f" BEGIN RAISE EXCEPTION '{name} is append-only' USING ERRCODE = 'restrict_violation';"
        " END; $$",
        f"CREATE TRIGGER {name}_reject_update_delete BEFORE UPDATE OR DELETE ON {name}"
        f" FOR EACH ROW EXECUTE FUNCTION {name}_reject_change()",
        f"CREATE TRIGGER {name}_reject_truncate BEFORE TRUNCATE ON {name}"
        f" FOR EACH STATEMENT EXECUTE FUNCTION {name}_reject_change()",
    )


def _sqlite_append_only(name: str, replaces: str) -> tuple[str, ...]:
    """Return the triggers; an insert that takes the place of a row fires no ``DELETE`` trigger."""
    message = f"BEGIN SELECT RAISE(ABORT, '{name} is append-only'); END"
    return (
        f"CREATE TRIGGER {name}_reject_replace BEFORE INSERT ON {name}"  # noqa: S608 - names of this file
        f" WHEN EXISTS (SELECT 1 FROM {name} r"
        f" WHERE r.rowid = NEW.rowid OR {replaces}) {message}",
        f"CREATE TRIGGER {name}_reject_update BEFORE UPDATE ON {name} {message}",
        f"CREATE TRIGGER {name}_reject_delete BEFORE DELETE ON {name} {message}",
    )


POSTGRES_REJECT_RULED = (
    f"CREATE FUNCTION {REJECT_RULED}() RETURNS trigger LANGUAGE plpgsql AS $$"  # noqa: S608 - names of this file
    f" DECLARE ruled {UNIT}.ruled_at%TYPE;"
    f" BEGIN SELECT ruled_at INTO ruled FROM {UNIT}"
    " WHERE assignment_id = NEW.assignment_id FOR SHARE;"
    f" IF ruled IS NOT NULL THEN RAISE EXCEPTION '{RULED_MESSAGE}'"
    " USING ERRCODE = 'restrict_violation'; END IF; RETURN NEW; END; $$",
    f"CREATE TRIGGER {REJECT_RULED} BEFORE INSERT ON {REVIEW}"
    f" FOR EACH ROW EXECUTE FUNCTION {REJECT_RULED}()",
)
SQLITE_REJECT_RULED = (
    f"CREATE TRIGGER {REJECT_RULED} BEFORE INSERT ON {REVIEW}"  # noqa: S608 - names of this file
    f" WHEN EXISTS (SELECT 1 FROM {UNIT} u"
    " WHERE u.assignment_id = NEW.assignment_id AND u.ruled_at IS NOT NULL)"
    f" BEGIN SELECT RAISE(ABORT, '{RULED_MESSAGE}'); END"
)

HISTORY_TRIGGERS = (
    f"CREATE TRIGGER {HISTORY}_reject_replace"  # noqa: S608 - names of this file
    f" BEFORE INSERT ON {HISTORY}"
    f" WHEN EXISTS (SELECT 1 FROM {HISTORY} e"
    " WHERE e.id = NEW.id OR e.rowid = NEW.rowid"
    " OR (e.run_id = NEW.run_id AND e.assignment_id = NEW.assignment_id"
    " AND e.event_no = NEW.event_no))"
    f" BEGIN SELECT RAISE(ABORT, '{HISTORY} is append-only'); END",
    f"CREATE TRIGGER {HISTORY}_reject_update BEFORE UPDATE ON {HISTORY}"
    f" BEGIN SELECT RAISE(ABORT, '{HISTORY} is append-only'); END",
    f"CREATE TRIGGER {HISTORY}_reject_delete BEFORE DELETE ON {HISTORY}"
    f" BEGIN SELECT RAISE(ABORT, '{HISTORY} is append-only'); END",
)
"""The triggers of ``b4e8d1c60a27``, word for word; a rebuild on SQLite loses them."""


def _is_sqlite() -> bool:
    """Return which of the two supported tiers this is.

    Raises:
        NotImplementedError: Another database; its triggers are not written.
    """
    name = op.get_context().dialect.name
    if name not in {"postgresql", "sqlite"}:
        raise NotImplementedError(f"the triggers of the rulings are not written for {name}")
    return name == "sqlite"


def _start_transaction() -> None:
    """Send a write that changes no row, because the SQLite driver opens none before a DDL."""
    unit = sa.table(UNIT, sa.column("review_version", sa.Integer()))
    op.execute(sa.update(unit).where(sa.false()).values(review_version=unit.c.review_version))


# --- the new tables ---------------------------------------------------------------------


def _create_vote_table() -> None:
    op.create_table(
        VOTE,
        sa.Column("id", sa.Uuid(), nullable=False, comment="Ruling identifier."),
        sa.Column("task_id", sa.Uuid(), nullable=False, comment="Task of the unit."),
        sa.Column("run_id", sa.Uuid(), nullable=False, comment="Run of the unit."),
        sa.Column(
            "assignment_id", sa.Uuid(), nullable=False, comment="Review unit that was ruled on."
        ),
        sa.Column(
            "review_revision_id", sa.Uuid(), nullable=False, comment="The review the arbiter saw."
        ),
        sa.Column(
            "item_no",
            sa.Integer(),
            nullable=False,
            comment="Place of the item among the disputed items of the unit; starts at 1.",
        ),
        sa.Column(
            "output_key", sa.String(length=120), nullable=False, comment="Output type of the item."
        ),
        sa.Column(
            "item_key",
            sa.Text(),
            nullable=False,
            comment="Derived key of the item within its output type; holds text of the answer.",
        ),
        sa.Column(
            "item_digest",
            sa.CHAR(length=64),
            nullable=False,
            comment="SHA-256 of item_key in hexadecimal; stands for it in the unique key.",
        ),
        sa.Column(
            "choice",
            sa.String(length=16),
            nullable=False,
            comment="Whose answer was taken: annotator, reviewer or neither.",
        ),
        sa.Column(
            "reason",
            sa.Text(),
            nullable=False,
            comment="Reason given for the ruling; empty when none, always written.",
        ),
        sa.Column(
            "ruled_by_membership_id",
            sa.Uuid(),
            nullable=False,
            comment="Membership that ruled; a membership of the same task.",
        ),
        sa.Column(
            "ruled_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the unit was ruled on (UTC); the same as the unit's.",
        ),
        sa.CheckConstraint(
            "item_no >= 1", name=op.f("ck_annotation_arbitration_vote_item_no_positive")
        ),
        sa.CheckConstraint(
            "choice IN ('annotator', 'reviewer', 'neither')",
            name=op.f("ck_annotation_arbitration_vote_choice_allowed"),
        ),
        sa.ForeignKeyConstraint(
            ["assignment_id"],
            [f"{UNIT}.assignment_id"],
            name="fk_annotation_arbitration_vote_unit",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["review_revision_id"],
            [f"{REVIEW}.id"],
            name="fk_annotation_arbitration_vote_review_revision",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "ruled_by_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_annotation_arbitration_vote_ruled_by_membership",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_annotation_arbitration_vote")),
        sa.UniqueConstraint(
            "assignment_id",
            "output_key",
            "item_digest",
            name="uq_annotation_arbitration_vote_unit_output_digest",
        ),
        sa.UniqueConstraint(
            "assignment_id", "item_no", name="uq_annotation_arbitration_vote_unit_item_no"
        ),
        comment="Append-only rulings on disputed items, one per unit and item.",
    )
    op.create_index("ix_annotation_arbitration_vote_run_choice", VOTE, ["run_id", "choice"])


def _create_final_table() -> None:
    op.create_table(
        FINAL,
        sa.Column(
            "assignment_id",
            sa.Uuid(),
            nullable=False,
            comment="Review unit the answer is of; one answer per unit.",
        ),
        sa.Column(
            "payload",
            sa.JSON(none_as_null=True),
            nullable=False,
            comment="Final answer of every output, what was left out with it and what it rests on.",
        ),
        sa.Column(
            "settled_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the unit was settled (UTC); the same as the unit's.",
        ),
        sa.ForeignKeyConstraint(
            ["assignment_id"],
            [f"{UNIT}.assignment_id"],
            name="fk_annotation_final_answer_unit",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("assignment_id", name=op.f("pk_annotation_final_answer")),
        comment="Append-only final answers of the units that were settled by a ruling.",
    )


def _create_append_only_triggers(on_sqlite: bool) -> None:
    for name, key in SQLITE_KEYS.items():
        # A table whose key is ``id`` can have that taken as well.
        replaces = f"r.id = NEW.id OR {key}" if name == VOTE else key
        statements = (
            _sqlite_append_only(name, replaces) if on_sqlite else _postgres_append_only(name)
        )
        for statement in statements:
            op.execute(statement)


# --- the unit ---------------------------------------------------------------------------


def _add_unit_columns() -> None:
    op.add_column(
        UNIT,
        sa.Column(
            "ruled_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the unit was ruled on (UTC); written once, NULL until then.",
        ),
    )
    op.add_column(
        UNIT,
        sa.Column(
            "ruled_by_membership_id",
            sa.Uuid(),
            nullable=True,
            comment="Membership that ruled on the unit; NULL until then.",
        ),
    )


def _add_unit_constraints() -> None:
    for name, condition in UNIT_CHECKS.items():
        op.create_check_constraint(op.f(name), UNIT, condition)
    op.create_foreign_key(
        UNIT_KEY,
        UNIT,
        "task_membership",
        ["task_id", "ruled_by_membership_id"],
        ["task_id", "id"],
        ondelete="RESTRICT",
    )


def _create_unit_index() -> None:
    ruled = sa.text("ruled_by_membership_id IS NOT NULL")
    op.create_index(
        UNIT_INDEX,
        UNIT,
        ["run_id", "ruled_by_membership_id"],
        postgresql_where=ruled,
        sqlite_where=ruled,
    )


def _definitions() -> Mapping[str, str]:
    """Return the text of every table, index and trigger of a SQLite database by its name."""
    rows = op.get_bind().exec_driver_sql(
        "SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL"
    )
    return {name: sql for name, sql in rows}


def _write_unit_definition(definition: str) -> None:
    """Put ``definition`` in the place of the stored one of the unit on SQLite."""
    connection = op.get_bind()
    number = connection.exec_driver_sql("PRAGMA schema_version").scalar_one()
    connection.exec_driver_sql("PRAGMA writable_schema = ON")
    try:
        connection.exec_driver_sql(
            "UPDATE sqlite_master SET sql = ? WHERE type = 'table' AND name = ?",
            (definition, UNIT),
        )
        # Every connection reads the definitions again when this number is another one.
        connection.exec_driver_sql(f"PRAGMA schema_version = {number + 1}")
    finally:
        connection.exec_driver_sql("PRAGMA writable_schema = OFF")


def _unexpected() -> RuntimeError:
    return RuntimeError(
        f"the definition of {UNIT} is not the one that was expected; nothing was changed"
    )


def _add_unit_constraints_on_sqlite() -> None:
    stored = _definitions()[UNIT].rstrip()
    names = (*UNIT_CHECKS, UNIT_KEY)
    if not stored.endswith("\n)") or any(name in stored for name in names):
        raise _unexpected()
    _write_unit_definition(f"{stored[:-2]}{UNIT_CONSTRAINTS}\n)")


def _drop_unit_constraints_on_sqlite() -> None:
    stored = _definitions()[UNIT]
    if stored.count(UNIT_CONSTRAINTS) != 1:
        raise _unexpected()
    _write_unit_definition(stored.replace(UNIT_CONSTRAINTS, ""))


def _prove(names: Collection[str]) -> None:
    """Raise, and so take everything back, unless the SQLite database is whole.

    Args:
        names: Every table, index and trigger there has to be, and no other.
    """
    connection = op.get_bind()
    problems = [row[0] for row in connection.exec_driver_sql("PRAGMA integrity_check")]
    if problems != ["ok"]:
        raise RuntimeError(f"the integrity check failed: {problems[0]}")
    if connection.exec_driver_sql("PRAGMA foreign_key_check").first() is not None:
        raise RuntimeError("a foreign key points at no row")
    if set(_definitions()) != set(names):
        raise RuntimeError("a table, an index or a trigger is missing or new")


# --- the history ------------------------------------------------------------------------


def _history_table(snapshot_condition: str) -> sa.Table:
    """Return the whole table as SQLite stores it, with this condition for the snapshot.

    It is written out, because a reflected table would lose constraints without a word. SQLite
    keeps no comments, so none are repeated here.
    """
    table = sa.Table(
        HISTORY,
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
        sa.CheckConstraint(snapshot_condition, name=op.f(SNAPSHOT_CHECK)),
        sa.CheckConstraint(
            ONE_SOURCE_AT_MOST, name=op.f("ck_annotation_history_event_one_source_at_most")
        ),
        sa.CheckConstraint(
            "event_no >= 1", name=op.f("ck_annotation_history_event_event_no_positive")
        ),
        sa.CheckConstraint(
            "lead_time_ms IS NULL OR lead_time_ms >= 0",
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
    )
    column = table.c
    sa.Index("ix_annotation_history_event_occurred_at", column.occurred_at)
    sa.Index("ix_annotation_history_event_account_session_id", column.account_session_id)
    sa.Index(
        "ix_annotation_history_event_assignment_actor_event_no",
        column.assignment_id,
        column.actor_membership_id,
        column.event_no,
    )
    return table


def _change_snapshot_check(condition: str, comment: str, old_comment: str) -> None:
    """Write the CHECK on the snapshot anew."""
    if not _is_sqlite():
        op.alter_column(HISTORY, "result_snapshot", comment=comment, existing_comment=old_comment)
        op.drop_constraint(op.f(SNAPSHOT_CHECK), HISTORY, type_="check")
        op.create_check_constraint(op.f(SNAPSHOT_CHECK), HISTORY, condition)
        return
    for event in ("delete", "update", "replace"):
        op.execute(f"DROP TRIGGER {HISTORY}_reject_{event}")
    table = _history_table(condition)
    with op.batch_alter_table(HISTORY, copy_from=table, recreate="always"):
        pass
    for statement in HISTORY_TRIGGERS:
        op.execute(statement)


# --- up and down ------------------------------------------------------------------------


def _count(name: str, *conditions: sa.ColumnElement[bool]) -> int:
    query = sa.select(sa.func.count()).select_from(sa.table(name)).where(*conditions)
    return op.get_bind().scalar(query) or 0


def _stop_when_something_was_ruled() -> None:
    votes, finals = _count(VOTE), _count(FINAL)
    units = _count(UNIT, sa.column("ruled_at").is_not(None))
    events = _count(
        HISTORY,
        sa.column("action", sa.String()) == "adjudicated",
        sa.column("result_snapshot").is_(None),
    )
    if votes or finals or units or events:
        raise RuntimeError(
            f"{votes} ruling(s) on {units} unit(s), {finals} final answer(s) and {events} event(s) "
            "of a ruling without a snapshot are stored, which the revision below cannot hold; "
            "nothing was changed. Restore the backup taken before the upgrade, or stay on the "
            "current revision."
        )


def _new_names() -> set[str]:
    """Return what this revision adds to a SQLite database, besides the columns."""
    triggers = {f"{t}_reject_{e}" for t in SQLITE_KEYS for e in ("replace", "update", "delete")}
    indexes = {"ix_annotation_arbitration_vote_run_choice", UNIT_INDEX}
    return {VOTE, FINAL, REJECT_RULED} | indexes | triggers


def upgrade() -> None:
    """Add the two tables and the two columns, freeze what was ruled on, loosen the CHECK."""
    on_sqlite = _is_sqlite()
    _start_transaction()
    before = set(_definitions()) if on_sqlite else set()
    _create_vote_table()
    _create_final_table()
    _create_append_only_triggers(on_sqlite)
    _add_unit_columns()
    if on_sqlite:
        _add_unit_constraints_on_sqlite()
        op.execute(SQLITE_REJECT_RULED)
    else:
        _add_unit_constraints()
        for statement in POSTGRES_REJECT_RULED:
            op.execute(statement)
    _create_unit_index()
    _change_snapshot_check(NEW_SNAPSHOT, NEW_SNAPSHOT_COMMENT, OLD_SNAPSHOT_COMMENT)
    if on_sqlite:
        _prove(before | _new_names())


def downgrade() -> None:
    """Take all of it back, unless something was ruled."""
    on_sqlite = _is_sqlite()
    _start_transaction()
    _stop_when_something_was_ruled()
    before = set(_definitions()) if on_sqlite else set()
    op.execute(f"DROP TRIGGER {REJECT_RULED}" + ("" if on_sqlite else f" ON {REVIEW}"))
    for name in (FINAL, VOTE):
        op.drop_table(name)
    op.drop_index(UNIT_INDEX, table_name=UNIT)
    if on_sqlite:
        _drop_unit_constraints_on_sqlite()
    else:
        for name in (f"{VOTE}_reject_change", f"{FINAL}_reject_change", REJECT_RULED):
            op.execute(f"DROP FUNCTION {name}()")
        op.drop_constraint(UNIT_KEY, UNIT, type_="foreignkey")
        for name in UNIT_CHECKS:
            op.drop_constraint(op.f(name), UNIT, type_="check")
    for column in reversed(UNIT_COLUMNS):
        op.drop_column(UNIT, column)
    _change_snapshot_check(OLD_SNAPSHOT, OLD_SNAPSHOT_COMMENT, NEW_SNAPSHOT_COMMENT)
    if on_sqlite:
        _prove(before - _new_names())
