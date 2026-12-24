"""allow dataset versions without content

Lets a replaced dataset version that no run ever used lose its content and keep its record
(unpublished-version-removal; data-table-dictionary §四). ``dataset_version`` gets
``imported_by_user_id`` and ``content_deleted_at`` and a third state, ``content_deleted``, in
which both digest columns are empty; ``task_run_item`` gets an index by item, because deleting an
item looks for the runs that hold it.

**The one change a sealed version may go through** is ``sealed`` to ``content_deleted``. The
database checks it itself (raw DDL, backend-agent-rules B5, exception 2): every other column but
the two digests and the time stays as it was, and four conditions hold: it is sealed, a later
version of the same dataset is bound to a task, no cycle of a run points at it, open or closed,
and no task is bound to it. Below such a version rows may only be deleted. There is no switch
that turns the protection off. On PostgreSQL the version row is locked first, so that a write
which is about to point at it is waited for.

**Whoever rebuilds ``task`` or ``task_run_cycle`` on SQLite** has to drop
``dataset_version_protect_sealed_update`` before and create it again after: from now on it
reads both tables.

**SQLite** cannot change a CHECK or drop a NOT NULL, and rebuilding ``dataset_version`` needs
foreign keys off, which works only outside a transaction. So the columns are added with
``ALTER TABLE`` and then the stored definition is edited (raw SQL, exception 1; "Making Other
Kinds Of Table Schema Changes" in SQLite's documentation, for changes that leave the stored rows as
they are). Each of the four pieces of text has to be there exactly once, or nothing is changed. The
whole database is checked afterwards, and everything is one transaction: a failure takes all
of it back.

Rows changed (raw DML, exception 3): one ``UPDATE`` for each version, which only writes
``imported_by_user_id``: the actor of its ``dataset_version.sealed`` audit record, else who
reviewed its last source file, else who created the dataset. It can be run again after a
downgrade and gives the same.

Data loss: none on upgrade. Downgrade loses who imported a version, which the next upgrade fills in
again. It stops before it changes anything when a version has lost its content, because that
state has no place in the revision below and the content does not come back: restore the backup
taken before the upgrade, or stay.

Revision ID: f4b7d2c81e63
Revises: d8b4f6a21c95
Create Date: 2026-12-24 17:00:00.000000
"""

import uuid
from collections.abc import Collection, Mapping, Sequence
from types import ModuleType

import sqlalchemy as sa
from alembic import context, op

# revision identifiers, used by Alembic.
revision: str = "f4b7d2c81e63"
down_revision: str | Sequence[str] | None = "d8b4f6a21c95"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DATASET_REVISION = "a7c3e5190b42"
"""The revision that made the triggers; an old revision never changes, so its text is used."""

TABLE = "dataset_version"
STATE_NAME = "ck_dataset_version_state_allowed"
FIELDS_NAME = "ck_dataset_version_sealed_fields_together"
IMPORTER_KEY = "fk_dataset_version_imported_by_user_id_users"
ITEM_INDEX = "ix_task_run_item_dataset_item_id"

OLD_STATES = "state IN ('draft', 'sealed')"
NEW_STATES = "state IN ('draft', 'sealed', 'content_deleted')"
OLD_FIELDS = (
    "(state = 'draft' AND content_digest IS NULL AND sealed_at IS NULL)"
    " OR (state = 'sealed' AND content_digest IS NOT NULL AND sealed_at IS NOT NULL)"
)
NEW_FIELDS = (
    "(state = 'draft' AND content_digest IS NULL AND digest_salt IS NOT NULL"
    " AND sealed_at IS NULL AND content_deleted_at IS NULL)"
    " OR (state = 'sealed' AND content_digest IS NOT NULL AND digest_salt IS NOT NULL"
    " AND sealed_at IS NOT NULL AND content_deleted_at IS NULL)"
    " OR (state = 'content_deleted' AND content_digest IS NULL AND digest_salt IS NULL"
    " AND sealed_at IS NOT NULL AND content_deleted_at IS NOT NULL)"
)

SQLITE_EDITS = (
    (OLD_FIELDS, NEW_FIELDS),
    (OLD_STATES, NEW_STATES),
    ("digest_salt CHAR(64) NOT NULL", "digest_salt CHAR(64)"),
    ("imported_by_user_id CHAR(32) CONSTRAINT", "imported_by_user_id CHAR(32) NOT NULL CONSTRAINT"),
)
"""What changes in the stored definition, once the two columns are in it."""

COMMENTS = {
    None: (
        "Complete dataset snapshots; a sealed one can never change again.",
        "Complete dataset snapshots; a sealed one never changes, but an unused one can lose its "
        "content.",
    ),
    "state": (
        "draft or sealed; a sealed version never goes back to draft.",
        "draft, sealed or content_deleted; it only ever goes forward.",
    ),
    "content_digest": (
        "Keyed digest of the whole snapshot; set when sealing, NULL in a draft.",
        "Keyed digest of the whole snapshot; set when sealing, NULL in a draft and without "
        "content.",
    ),
    "digest_salt": (
        "Random hex input of content_digest; never returned, logged or audited.",
        "Random hex input of content_digest, NULL without content; never returned, logged or "
        "audited.",
    ),
}
"""The comment of the table and of three columns, before and after; PostgreSQL only."""
IMPORTER_COMMENT = "Account that imported the version; stays when the content is deleted."
DELETED_COMMENT = "When the content was deleted (UTC); NULL while the version has its content."

_version = sa.table(
    TABLE,
    sa.column("id", sa.Uuid()),
    sa.column("dataset_id", sa.Uuid()),
    sa.column("state", sa.String()),
    sa.column("imported_by_user_id", sa.Uuid()),
)
_dataset = sa.table(
    "dataset", sa.column("id", sa.Uuid()), sa.column("created_by_user_id", sa.Uuid())
)
_batch = sa.table(
    "dataset_import_batch",
    sa.column("dataset_version_id", sa.Uuid()),
    sa.column("source_ordinal", sa.Integer()),
    sa.column("reviewed_by_user_id", sa.Uuid()),
)
_audit = sa.table(
    "audit_events",
    sa.column("action", sa.String()),
    sa.column("target_id", sa.String()),
    sa.column("actor_user_id", sa.Uuid()),
)

# --- The protection, on both tiers -----------------------------------------------------

STILL_NEEDED = (
    "(NOT EXISTS (SELECT 1 FROM dataset_version n JOIN task t ON t.dataset_version_id = n.id"
    " WHERE n.dataset_id = OLD.dataset_id AND n.version_no > OLD.version_no)"
    " OR EXISTS (SELECT 1 FROM task t WHERE t.dataset_version_id = OLD.id)"
    " OR EXISTS (SELECT 1 FROM task_run_cycle r WHERE r.dataset_version_id = OLD.id))"
)
"""Three of the four conditions, turned round: not replaced, bound, or used by a cycle."""
KEPT_COLUMNS = (
    "version_no",
    "parent_version_id",
    "created_at",
    "imported_by_user_id",
    "sealed_at",
)
"""What stays when the content goes, besides the two identifiers."""


def _sealed_triggers() -> ModuleType:
    """Return the revision that made the triggers, for their text."""
    script = context.script.get_revision(DATASET_REVISION)
    if script is None:
        raise RuntimeError(f"revision {DATASET_REVISION} is missing")
    return script.module


def _replaced(text: str, old: str, new: str) -> str:
    if old not in text:
        raise RuntimeError(f"the text to change is not there: {old}")
    return text.replace(old, new)


def _sqlite_trigger(statement: str) -> str:
    """Return a trigger of ``DATASET_REVISION`` with the rules of this revision."""
    name = statement.split()[2]
    if name == f"{TABLE}_protect_sealed_delete":
        return _replaced(statement, "OLD.state = 'sealed'", "OLD.state <> 'draft'")
    if name.endswith("_delete"):
        return statement  # Below a version without content, rows may only be deleted.
    if name == f"{TABLE}_protect_sealed_insert":
        statement = _replaced(statement, "NEW.state = 'sealed'", "NEW.state <> 'draft'")
    if name == f"{TABLE}_protect_sealed_update":
        changed = " OR ".join(f"NEW.{column} IS NOT OLD.{column}" for column in KEPT_COLUMNS)
        statement = _replaced(
            statement,
            "OLD.state = 'sealed'",
            "(OLD.state <> 'draft'"
            " AND NOT (OLD.state = 'sealed' AND NEW.state = 'content_deleted'))",
        )
        # The row itself has its own number, and it may change now.
        statement = _replaced(
            statement,
            "v.version_no = NEW.version_no",
            "v.version_no = NEW.version_no AND v.id <> OLD.id",
        )
        statement = _replaced(
            statement,
            " BEGIN SELECT",
            " OR (NEW.state = 'content_deleted'"
            f" AND (OLD.state <> 'sealed' OR {changed} OR {STILL_NEEDED})) BEGIN SELECT",
        )
    return _replaced(statement, "v.state = 'sealed'", "v.state <> 'draft'")


def _postgres_version_function(sealed: str, moved: str) -> str:
    """Return the trigger function of ``dataset_version``.

    Args:
        sealed: The message that a sealed version never changes.
        moved: The message that a row never moves.
    """
    kept = ("id", "dataset_id", *KEPT_COLUMNS)
    refuse = f"RAISE EXCEPTION '{sealed}' USING ERRCODE = 'restrict_violation'"
    return f"""
CREATE OR REPLACE FUNCTION dataset_version_protect_sealed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.state <> 'draft' THEN
            {refuse};
        END IF;
        RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' THEN
        IF OLD.state <> 'draft' THEN
            {refuse};
        END IF;
        RETURN OLD;
    END IF;
    IF OLD.state = 'sealed' AND NEW.state = 'content_deleted' THEN
        IF ({", ".join(f"NEW.{column}" for column in kept)})
            IS DISTINCT FROM ({", ".join(f"OLD.{column}" for column in kept)}) THEN
            {refuse};
        END IF;
        PERFORM 1 FROM dataset_version v WHERE v.id = OLD.id FOR UPDATE;
        IF {STILL_NEEDED} THEN
            {refuse};
        END IF;
        RETURN NEW;
    END IF;
    IF OLD.state <> 'draft' OR NEW.state = 'content_deleted' THEN
        {refuse};
    END IF;
    IF NEW.id <> OLD.id OR NEW.dataset_id <> OLD.dataset_id THEN
        RAISE EXCEPTION '{moved}' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END;
$$
"""


def _postgres_functions(sealed: ModuleType, *, new: bool) -> list[str]:
    """Return the four trigger functions, with the rules of this revision or the ones before."""
    before = [
        _replaced(statement, "CREATE FUNCTION", "CREATE OR REPLACE FUNCTION")
        for statement in sealed.POSTGRES_UPGRADE
        if "CREATE FUNCTION" in statement and "_protect_sealed()" in statement
    ]
    if len(before) != len(sealed.PROTECTED_TABLES):
        raise RuntimeError(f"revision {DATASET_REVISION} has other functions than expected")
    if not new:
        return before
    return [
        _postgres_version_function(sealed.SEALED_MESSAGE, sealed.MOVED_MESSAGE),
        *(
            _replaced(
                statement,
                "IF version_state = 'sealed' THEN",
                "IF version_state = 'sealed'"
                " OR (version_state = 'content_deleted' AND TG_OP <> 'DELETE') THEN",
            )
            for statement in before[1:]
        ),
    ]


def _postgres_version_trigger(sealed: ModuleType) -> str:
    name = f"CREATE TRIGGER {TABLE}_protect_sealed "
    [statement] = [each for each in sealed.POSTGRES_UPGRADE if each.startswith(name)]
    return str(statement)


# --- Steps -----------------------------------------------------------------------------


def _is_sqlite() -> bool:
    name = op.get_context().dialect.name
    if name not in {"postgresql", "sqlite"}:
        raise NotImplementedError(f"dataset versions without content are not written for {name}")
    return name == "sqlite"


def _start_transaction() -> None:
    """Send a write that changes no row, because the SQLite driver opens none before DDL."""
    op.execute(sa.update(_version).where(sa.false()).values(state=_version.c.state))


def _run_pending_checks() -> None:
    """Run deferred checks now, because PostgreSQL alters no table that still has some."""
    op.execute("SET CONSTRAINTS ALL IMMEDIATE")
    op.execute("SET CONSTRAINTS ALL DEFERRED")


def _fill_importers() -> None:
    """Write who imported each version; one ``UPDATE`` a version.

    The audit log names its targets with hyphens and SQLite stores identifiers without, so they
    are compared here and not by a join.
    """
    connection = op.get_bind()
    sealed_by: dict[uuid.UUID, uuid.UUID] = {}
    for target, actor in connection.execute(
        sa.select(_audit.c.target_id, _audit.c.actor_user_id).where(
            _audit.c.action == "dataset_version.sealed", _audit.c.actor_user_id.is_not(None)
        )
    ):
        sealed_by[uuid.UUID(target)] = actor
    # In the order of the files, so the last one stays.
    reviewed_by = dict(
        connection.execute(
            sa.select(_batch.c.dataset_version_id, _batch.c.reviewed_by_user_id).order_by(
                _batch.c.source_ordinal
            )
        )
        .tuples()
        .all()
    )
    versions = connection.execute(
        sa.select(_version.c.id, _dataset.c.created_by_user_id).join(
            _dataset, _dataset.c.id == _version.c.dataset_id
        )
    ).all()
    for version_id, creator in versions:
        importer = sealed_by.get(version_id) or reviewed_by.get(version_id) or creator
        connection.execute(
            sa.update(_version)
            .where(_version.c.id == version_id)
            .values(imported_by_user_id=importer)
        )


def _definitions() -> Mapping[str, str]:
    """Return the text of every table, index and trigger of a SQLite database by its name."""
    rows = op.get_bind().exec_driver_sql(
        "SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL"
    )
    return {name: sql for name, sql in rows}


def _edit_definition(edits: Sequence[tuple[str, str]]) -> None:
    """Change the stored definition of ``dataset_version`` on SQLite, or nothing at all."""
    connection = op.get_bind()
    definition = _definitions()[TABLE]
    for old, new in edits:
        if definition.count(old) != 1:
            raise RuntimeError(
                f"the definition of {TABLE} is not the one revision {down_revision} left; "
                "nothing was changed"
            )
        definition = definition.replace(old, new)
    number = connection.exec_driver_sql("PRAGMA schema_version").scalar_one()
    connection.exec_driver_sql("PRAGMA writable_schema = ON")
    try:
        connection.exec_driver_sql(
            "UPDATE sqlite_master SET sql = ? WHERE type = 'table' AND name = ?",
            (definition, TABLE),
        )
        # Every connection reads the definitions again when this number is another one.
        connection.exec_driver_sql(f"PRAGMA schema_version = {number + 1}")
    finally:
        connection.exec_driver_sql("PRAGMA writable_schema = OFF")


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


def _upgrade_sqlite(sealed: ModuleType) -> None:
    before = set(_definitions())
    for statement in sealed.SQLITE_DOWNGRADE:
        op.execute(statement)
    references = "REFERENCES users (id) ON DELETE RESTRICT"
    # The comment repeats the key in the form SQLAlchemy finds; revision e2c94b7d10a6 says why.
    op.execute(
        f"ALTER TABLE {TABLE} ADD COLUMN imported_by_user_id CHAR(32) "
        f"CONSTRAINT {IMPORTER_KEY} {references} "
        f"/* CONSTRAINT {IMPORTER_KEY} FOREIGN KEY (imported_by_user_id) {references} */"
    )
    op.execute(f"ALTER TABLE {TABLE} ADD COLUMN content_deleted_at DATETIME")
    _fill_importers()
    _edit_definition(SQLITE_EDITS)
    op.create_index(ITEM_INDEX, "task_run_item", ["dataset_item_id"])
    for statement in sealed.SQLITE_UPGRADE:
        op.execute(_sqlite_trigger(statement))
    _prove(before | {ITEM_INDEX})


def _downgrade_sqlite(sealed: ModuleType) -> None:
    before = set(_definitions())
    for statement in sealed.SQLITE_DOWNGRADE:
        op.execute(statement)
    _edit_definition([(new, old) for old, new in SQLITE_EDITS])
    op.drop_index(ITEM_INDEX, table_name="task_run_item")
    op.execute(f"ALTER TABLE {TABLE} DROP COLUMN content_deleted_at")
    op.execute(f"ALTER TABLE {TABLE} DROP COLUMN imported_by_user_id")
    for statement in sealed.SQLITE_UPGRADE:
        op.execute(statement)
    _prove(before - {ITEM_INDEX})


def _replace_checks(states: str, fields: str) -> None:
    op.drop_constraint(op.f(STATE_NAME), TABLE, type_="check")
    op.drop_constraint(op.f(FIELDS_NAME), TABLE, type_="check")
    op.create_check_constraint(op.f(STATE_NAME), TABLE, states)
    op.create_check_constraint(op.f(FIELDS_NAME), TABLE, fields)


def _comment(which: int) -> None:
    """Write the comments of before (0) or after (1) this revision."""
    for column, texts in COMMENTS.items():
        if column is None:
            op.create_table_comment(TABLE, texts[which], existing_comment=texts[1 - which])
        else:
            op.alter_column(TABLE, column, comment=texts[which], existing_comment=texts[1 - which])


def _upgrade_postgres(sealed: ModuleType) -> None:
    _run_pending_checks()
    op.execute(f"DROP TRIGGER {TABLE}_protect_sealed ON {TABLE}")
    op.add_column(
        TABLE,
        sa.Column("imported_by_user_id", sa.Uuid(), nullable=True, comment=IMPORTER_COMMENT),
    )
    op.create_foreign_key(
        IMPORTER_KEY, TABLE, "users", ["imported_by_user_id"], ["id"], ondelete="RESTRICT"
    )
    op.add_column(
        TABLE,
        sa.Column(
            "content_deleted_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment=DELETED_COMMENT,
        ),
    )
    _fill_importers()
    _run_pending_checks()
    op.alter_column(TABLE, "imported_by_user_id", nullable=False)
    op.alter_column(TABLE, "digest_salt", nullable=True)
    _replace_checks(NEW_STATES, NEW_FIELDS)
    _comment(1)
    for function in _postgres_functions(sealed, new=True):
        op.execute(function)
    op.execute(_postgres_version_trigger(sealed))
    op.create_index(ITEM_INDEX, "task_run_item", ["dataset_item_id"])


def _downgrade_postgres(sealed: ModuleType) -> None:
    _run_pending_checks()
    op.execute(f"DROP TRIGGER {TABLE}_protect_sealed ON {TABLE}")
    op.drop_index(ITEM_INDEX, table_name="task_run_item")
    _replace_checks(OLD_STATES, OLD_FIELDS)
    op.alter_column(TABLE, "digest_salt", nullable=False)
    op.drop_column(TABLE, "content_deleted_at")
    op.drop_column(TABLE, "imported_by_user_id")
    _comment(0)
    for function in _postgres_functions(sealed, new=False):
        op.execute(function)
    op.execute(_postgres_version_trigger(sealed))


def _stop_when_content_is_gone() -> None:
    gone = (
        op.get_bind()
        .execute(
            sa.select(sa.func.count())
            .select_from(_version)
            .where(_version.c.state == "content_deleted")
        )
        .scalar_one()
    )
    if gone:
        raise RuntimeError(
            f"{gone} dataset version(s) lost their content, which the revision below cannot "
            "hold. Restore the backup taken before the upgrade, or stay on the current revision."
        )


def upgrade() -> None:
    """Add the two columns and the third state, and let the database guard the way to it."""
    sealed = _sealed_triggers()
    _start_transaction()
    if _is_sqlite():
        _upgrade_sqlite(sealed)
    else:
        _upgrade_postgres(sealed)


def downgrade() -> None:
    """Take all of it back; stops while any version has lost its content."""
    _stop_when_content_is_gone()
    sealed = _sealed_triggers()
    _start_transaction()
    if _is_sqlite():
        _downgrade_sqlite(sealed)
    else:
        _downgrade_postgres(sealed)
