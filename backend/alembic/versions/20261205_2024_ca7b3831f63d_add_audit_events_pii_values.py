"""add audit events pii values

Adds ``audit_events.pii_values``, the nullable JSON column that holds the personal-data
values of a record apart from ``payload_summary``, and narrows the append-only
protection so that the one update it lets through is clearing those values: turning
``pii_values`` from a value into SQL ``NULL`` while the other ten columns stay exactly
as they were. ``DELETE`` stays rejected on both tiers, and ``TRUNCATE`` on PostgreSQL.
The partial index ``ix_audit_events_pii_pending (occurred_at, id) WHERE pii_values IS
NOT NULL`` serves the daily job that clears values older than 13 months.

``upgrade`` runs in this order: drop the old update trigger, add the column (plain
``op.add_column``, never batch mode, which on SQLite would rebuild the table and lose
its four triggers), rewrite the comments on PostgreSQL (SQLite keeps no comments), move
the personal data of the existing rows, create the partial index, create the new
triggers. ``downgrade`` reverses it.

Two exceptions of backend-agent-rules B5 apply. (2) The triggers are raw DDL: neither
tier has a portable construct for them. PostgreSQL gets the plpgsql function
``audit_events_guard_update()`` behind the ``BEFORE UPDATE FOR EACH ROW`` trigger
``audit_events_guard_update``, and ``audit_events_reject_delete``, a ``BEFORE DELETE FOR
EACH ROW`` trigger on the existing ``audit_events_reject_change()``; SQLite gets a
``BEFORE UPDATE`` trigger ``audit_events_guard_update`` that raises unless the update is
the allowed one. Both compare every other column with ``IS NOT DISTINCT FROM`` (``IS``
on SQLite), and ``payload_summary`` as text, so a ``json`` value that only differs in
whitespace or key order still counts as changed. (3) The data move rewrites existing
rows, with SQLAlchemy Core ``select`` and ``update`` only: in every ``user.created`` and
``user.updated`` row, each non-null ``name`` or ``email`` cell moves to ``pii_values``,
its place in ``payload_summary`` becomes ``null`` and the summary gains a ``pii`` key
listing the moved cells. ``PII_ACTIONS`` and ``PII_FIELDS`` are a snapshot of the action
registry (``app.core.audit_registry``) when this migration was written; the migration
never imports application code, so a later registry change does not reach it.

Every step can run again. PostgreSQL runs the revision in one transaction, so a failure
rolls all of it back. SQLite's DDL commits early, so a failure part-way leaves the steps
before it in place; each step is idempotent (``IF EXISTS`` and ``IF NOT EXISTS``, the
column is added only when the inspector does not see it, rows that already carry a
``pii`` key are skipped), so running this same revision again carries on from there.

Any later migration that adds a column to ``audit_events`` must update the allowed
update in ``audit_events_guard_update`` on both tiers at the same time. The trigger
lists the columns it holds still; a column missing from that list could be changed by
the clearing update.

Data loss on downgrade: ``downgrade`` moves every value still in ``pii_values`` back
into its cell of ``payload_summary``, drops the ``pii`` keys, the index and the column,
and restores the reject-every-update trigger, so rows written before this revision read
back as the same JSON. Values that were cleared after the upgrade cannot come back:
their cells stay ``null``. In production, never downgrade past this revision.

Revision ID: ca7b3831f63d
Revises: 5621efad6f67
Create Date: 2026-12-05 20:24:00.000000
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "ca7b3831f63d"
down_revision: str | Sequence[str] | None = "5621efad6f67"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "audit_events"
COLUMN = "pii_values"
INDEX = "ix_audit_events_pii_pending"
PENDING = "pii_values IS NOT NULL"
BATCH_SIZE = 500

PII_ACTIONS = ("user.created", "user.updated")
"""Actions with personal-data fields in the registry when this revision was written."""

PII_FIELDS = frozenset({"name", "email"})
"""The fields registered with ``pii=True`` for ``PII_ACTIONS`` at that time."""

SLOTS = ("from", "to")

PII_VALUES_COMMENT = (
    "Registered personal-data values moved out of payload_summary;"
    " set to NULL once, when they are removed."
)
TABLE_COMMENT = (
    "Audit log of changes; rows are never deleted, and the only allowed update clears pii_values."
)
OLD_TABLE_COMMENT = "Append-only audit log of changes; rows are never updated or deleted."
PAYLOAD_SUMMARY_COMMENT = (
    "Registered fields only, shaped as changes and details; personal-data cells are"
    " null and marked under pii. Never passwords, tokens or answers."
)
OLD_PAYLOAD_SUMMARY_COMMENT = (
    "Registered fields only, shaped as changes and details; never passwords, tokens or answers."
)

OTHER_COLUMNS = (
    "id",
    "actor_user_id",
    "actor_role",
    "action",
    "task_id",
    "target_type",
    "target_id",
    "request_id",
    "occurred_at",
)
"""Every column but ``pii_values`` and ``payload_summary``, compared value for value."""

POSTGRES_ALLOWED = " AND ".join(
    [
        "OLD.pii_values IS NOT NULL",
        "NEW.pii_values IS NULL",
        *(f"NEW.{name} IS NOT DISTINCT FROM OLD.{name}" for name in OTHER_COLUMNS),
        "NEW.payload_summary::text IS NOT DISTINCT FROM OLD.payload_summary::text",
    ]
)
SQLITE_ALLOWED = " AND ".join(
    [
        "OLD.pii_values IS NOT NULL",
        "NEW.pii_values IS NULL",
        *(f"NEW.{name} IS OLD.{name}" for name in OTHER_COLUMNS),
        "NEW.payload_summary IS OLD.payload_summary",
    ]
)

POSTGRES_DROP_OLD = ("DROP TRIGGER IF EXISTS audit_events_reject_update_delete ON audit_events",)
POSTGRES_CREATE_NEW = (
    "CREATE OR REPLACE FUNCTION audit_events_guard_update() RETURNS trigger"
    " LANGUAGE plpgsql AS $$"
    " BEGIN"
    f" IF {POSTGRES_ALLOWED} THEN"
    "  RETURN NEW;"
    " END IF;"
    " RAISE EXCEPTION 'audit_events is append-only'"
    " USING ERRCODE = 'restrict_violation';"
    " END;"
    " $$",
    "DROP TRIGGER IF EXISTS audit_events_guard_update ON audit_events",
    "CREATE TRIGGER audit_events_guard_update"
    " BEFORE UPDATE ON audit_events"
    " FOR EACH ROW EXECUTE FUNCTION audit_events_guard_update()",
    "DROP TRIGGER IF EXISTS audit_events_reject_delete ON audit_events",
    "CREATE TRIGGER audit_events_reject_delete"
    " BEFORE DELETE ON audit_events"
    " FOR EACH ROW EXECUTE FUNCTION audit_events_reject_change()",
)
POSTGRES_DROP_NEW = (
    "DROP TRIGGER IF EXISTS audit_events_guard_update ON audit_events",
    "DROP TRIGGER IF EXISTS audit_events_reject_delete ON audit_events",
    "DROP FUNCTION IF EXISTS audit_events_guard_update()",
)
POSTGRES_CREATE_OLD = (
    "DROP TRIGGER IF EXISTS audit_events_reject_update_delete ON audit_events",
    "CREATE TRIGGER audit_events_reject_update_delete"
    " BEFORE UPDATE OR DELETE ON audit_events"
    " FOR EACH ROW EXECUTE FUNCTION audit_events_reject_change()",
)

SQLITE_DROP_OLD = ("DROP TRIGGER IF EXISTS audit_events_reject_update",)
SQLITE_CREATE_NEW = (
    "CREATE TRIGGER IF NOT EXISTS audit_events_guard_update BEFORE UPDATE ON audit_events"
    f" WHEN NOT ({SQLITE_ALLOWED})"
    " BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END",
)
SQLITE_DROP_NEW = ("DROP TRIGGER IF EXISTS audit_events_guard_update",)
SQLITE_CREATE_OLD = (
    "CREATE TRIGGER IF NOT EXISTS audit_events_reject_update BEFORE UPDATE ON audit_events"
    " BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END",
)

EVENTS = sa.table(
    TABLE,
    sa.column("id", sa.Integer()),
    sa.column("action", sa.String()),
    sa.column("payload_summary", sa.JSON()),
    sa.column(COLUMN, sa.JSON(none_as_null=True)),
)
"""The columns the data moves read and write, independent of the application model."""


def _dialect() -> str:
    """Return ``postgresql`` or ``sqlite``.

    The data moves and the column check need a live connection, so this revision does
    not run with ``--sql``.
    """
    name = op.get_context().dialect.name
    if name not in {"postgresql", "sqlite"}:
        raise NotImplementedError(f"audit_events triggers are not written for {name}")
    return name


def _execute(statements: Sequence[str]) -> None:
    for statement in statements:
        op.execute(statement)


def _has_column() -> bool:
    columns = sa.inspect(op.get_bind()).get_columns(TABLE)
    return any(column["name"] == COLUMN for column in columns)


def split_personal_data(
    summary: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]] | None:
    """Return ``(summary, pii_values)`` with the personal data moved, or ``None``.

    ``None`` means there is nothing to move: the row already has a ``pii`` key, or none
    of its ``PII_FIELDS`` cells holds a value. Otherwise every non-null ``changes.<field>
    .from``/``.to`` and ``details.<field>`` cell of a ``PII_FIELDS`` field is set to
    ``null`` in the returned summary and copied into the returned values, and the summary
    gains ``pii``: ``{"changes": {field: [slots]}, "details": [fields]}``.
    """
    if "pii" in summary:
        return None
    changes = {name: dict(cell) for name, cell in summary.get("changes", {}).items()}
    details = dict(summary.get("details", {}))
    marked_changes: dict[str, list[str]] = {}
    moved_changes: dict[str, dict[str, Any]] = {}
    for name in sorted(PII_FIELDS & changes.keys()):
        slots = [slot for slot in SLOTS if changes[name].get(slot) is not None]
        if slots:
            marked_changes[name] = slots
            moved_changes[name] = {slot: changes[name][slot] for slot in slots}
            changes[name].update(dict.fromkeys(slots))
    marked_details = sorted(n for n in PII_FIELDS & details.keys() if details[n] is not None)
    moved_details = {name: details[name] for name in marked_details}
    details.update(dict.fromkeys(marked_details))
    if not marked_changes and not marked_details:
        return None
    marks = {"changes": marked_changes, "details": marked_details}
    moved = {"changes": moved_changes, "details": moved_details}
    return {**summary, "changes": changes, "details": details, "pii": marks}, moved


def merge_personal_data(
    summary: dict[str, Any], values: dict[str, Any] | None
) -> dict[str, Any] | None:
    """Return ``summary`` with the values put back and ``pii`` removed, or ``None``.

    ``None`` means the row has no ``pii`` key. A cleared row (``values`` is ``None``)
    keeps ``null`` in its marked cells.
    """
    marks = summary.get("pii")
    if marks is None:
        return None
    restored = {key: value for key, value in summary.items() if key != "pii"}
    if values is None:
        return restored
    changes = {name: dict(cell) for name, cell in restored.get("changes", {}).items()}
    for name, slots in marks.get("changes", {}).items():
        for slot in slots:
            changes[name][slot] = values["changes"][name][slot]
    details = dict(restored.get("details", {}))
    for name in marks.get("details", []):
        details[name] = values["details"][name]
    return {**restored, "changes": changes, "details": details}


def _batches(where: sa.ColumnElement[bool]) -> Any:
    """Yield the rows matching ``where`` in ``id`` order, ``BATCH_SIZE`` at a time."""
    bind = op.get_bind()
    last_id = 0
    while True:
        rows = bind.execute(
            sa.select(EVENTS.c.id, EVENTS.c.payload_summary, EVENTS.c[COLUMN])
            .where(where, EVENTS.c.id > last_id)
            .order_by(EVENTS.c.id)
            .limit(BATCH_SIZE)
        ).all()
        if not rows:
            return
        yield rows
        last_id = rows[-1].id


def _move_personal_data_out() -> None:
    bind = op.get_bind()
    for rows in _batches(EVENTS.c.action.in_(PII_ACTIONS)):
        for row in rows:
            split = split_personal_data(row.payload_summary)
            if split is None:
                continue
            summary, values = split
            bind.execute(
                sa.update(EVENTS)
                .where(EVENTS.c.id == row.id)
                .values(payload_summary=summary, **{COLUMN: values})
            )


def _move_personal_data_back() -> None:
    bind = op.get_bind()
    for rows in _batches(sa.true()):
        for row in rows:
            restored = merge_personal_data(row.payload_summary, row._mapping[COLUMN])
            if restored is None:
                continue
            bind.execute(
                sa.update(EVENTS).where(EVENTS.c.id == row.id).values(payload_summary=restored)
            )


def upgrade() -> None:
    """Apply this revision; each step is idempotent, so a failed SQLite run can be rerun."""
    postgres = _dialect() == "postgresql"
    _execute(POSTGRES_DROP_OLD if postgres else SQLITE_DROP_OLD)
    if not _has_column():
        op.add_column(
            TABLE,
            sa.Column(
                COLUMN, sa.JSON(none_as_null=True), nullable=True, comment=PII_VALUES_COMMENT
            ),
        )
    if postgres:
        op.alter_column(
            TABLE,
            "payload_summary",
            existing_type=sa.JSON(),
            existing_nullable=False,
            comment=PAYLOAD_SUMMARY_COMMENT,
            existing_comment=OLD_PAYLOAD_SUMMARY_COMMENT,
        )
        op.create_table_comment(TABLE, TABLE_COMMENT, existing_comment=OLD_TABLE_COMMENT)
    _move_personal_data_out()
    op.create_index(
        INDEX,
        TABLE,
        ["occurred_at", "id"],
        unique=False,
        postgresql_where=sa.text(PENDING),
        sqlite_where=sa.text(PENDING),
        if_not_exists=True,
    )
    _execute(POSTGRES_CREATE_NEW if postgres else SQLITE_CREATE_NEW)


def downgrade() -> None:
    """Revert ``upgrade``; values cleared after the upgrade stay ``null``."""
    postgres = _dialect() == "postgresql"
    _execute(POSTGRES_DROP_NEW if postgres else SQLITE_DROP_NEW)
    if _has_column():
        _move_personal_data_back()
    op.drop_index(INDEX, table_name=TABLE, if_exists=True)
    if _has_column():
        op.drop_column(TABLE, COLUMN)
    if postgres:
        op.alter_column(
            TABLE,
            "payload_summary",
            existing_type=sa.JSON(),
            existing_nullable=False,
            comment=OLD_PAYLOAD_SUMMARY_COMMENT,
            existing_comment=PAYLOAD_SUMMARY_COMMENT,
        )
        op.create_table_comment(TABLE, OLD_TABLE_COMMENT, existing_comment=TABLE_COMMENT)
    _execute(POSTGRES_CREATE_OLD if postgres else SQLITE_CREATE_OLD)
