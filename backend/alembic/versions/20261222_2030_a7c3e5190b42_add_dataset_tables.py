"""add dataset tables

Creates the five ``dataset`` tables (data-table-dictionary §四; dataset-import system-design
§資料模型異動) and the protection of sealed versions, and adds ``task.dataset_version_id``.
``dataset_version`` leaves out the two withdrawal columns of the dictionary, which nobody can
write yet. The JSON columns are ``json`` on PostgreSQL, not ``jsonb``: source files may hold
``U+0000``, lone surrogates and numbers whose spelling must survive.

**Sealed versions never change.** Once ``dataset_version.state`` is ``sealed``, both tiers
refuse every write to the version, its batches, its items and its private rows. Neither tier
has a portable construct for that, so it is raw DDL, the second exception of
backend-agent-rules B5. What the triggers refuse:

* changing or deleting a sealed version or a row below it, and adding a row below it;
* inserting a version that is already sealed; going back to draft is a change like any other;
* moving a row: the identifier and the parent of a version, batch, item or private row never
  change, sealed or not, so nothing can be carried into or out of a sealed version, and no
  concurrent move can slip between the check of a row and the write below it;
* PostgreSQL ``TRUNCATE``, also when it arrives through ``CASCADE``;
* SQLite ``INSERT OR REPLACE`` and ``UPDATE OR REPLACE``: the row they replace is deleted
  without firing a delete trigger, so the insert and update triggers look for a sealed row
  that shares a key, the hidden ``rowid`` included.

On PostgreSQL the row triggers read the version with ``FOR SHARE``. Sealing updates that row,
so a write below a version and its sealing wait for each other: the later one sees the
outcome of the earlier. A parent that is not visible is refused as well, instead of being
left to the foreign key check, which runs later and could see a version that was created and
sealed by another transaction in between. SQLite has one writer at a time and needs neither.
Both tiers reach SQLAlchemy as ``IntegrityError``.

A later migration that rebuilds ``dataset_version``, ``dataset_import_batch``,
``dataset_item`` or ``dataset_item_private`` in SQLite batch mode must create their triggers
again, because the rebuild drops them.

``task.dataset_version_id`` is added with one raw ``ADD COLUMN`` that carries the foreign key
as a column constraint, the same on both tiers, so ``task`` is not rebuilt and both
directions run with tasks in it. The SQL comment repeats the key in the form SQLAlchemy
matches when it reads the schema back from SQLite; revision ``e2c94b7d10a6`` explains both.

``task_run_cycle.dataset_version_id`` and ``task_run_item.dataset_item_id`` landed without a
foreign key and get it here. SQLite rebuilds a table to add one, which works only while
nothing refers to a row of it, so both tables have to be empty. **Data loss:** on the Lite
tier the rounds published from the stand-in dataset are deleted with their items, slots,
records, scoring jobs, results and history, and their tasks become drafts; no other row and
no audit record is touched, and the log says how many cycles went. If a single cycle was not
made by the stand-in, or PostgreSQL, where the stand-in could not be turned on, has any
cycle, the upgrade stops before it changes anything.

Downgrade stops when there is any dataset: a sealed version must not be deleted, and the
stored source files would be left behind with nothing that knows them. Without datasets it
drops everything this revision made and loses no data; the deleted rounds do not come back.

Revision ID: a7c3e5190b42
Revises: e2c94b7d10a6
Create Date: 2026-12-22 20:30:00.000000
"""

import logging
import uuid
from collections.abc import Sequence
from typing import NamedTuple

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a7c3e5190b42"
down_revision: str | Sequence[str] | None = "e2c94b7d10a6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TASK_FK = "fk_task_dataset_version_id_dataset_version"
TASK_INDEX = "uq_task_dataset_version_id"
TASK_COLUMN_COMMENT = (
    "Sealed dataset version the task is bound to, at most one task per version; "
    "NULL for a task created without a dataset."
)

logger = logging.getLogger(f"alembic.revision.{revision}")

STAND_IN_NAMESPACE = uuid.UUID("9d0c6d7e-5b0e-4f3b-8a51-0f6f1c7f1146")
"""The stand-in's version of a task is the UUID version 5 of the task's identifier in it."""

ROUND_TABLES = (
    "task_trial_iaa_result",
    "annotation_history_event",
    "annotation_record",
    "submission",
    "task_annotation_assignment",
    "task_run_item",
    "task_run",
    "task_sample_snapshot",
    "task_trial_round",
)
"""Everything below a publication cycle, children first; each row belongs to one cycle."""

_task = sa.table(
    "task",
    sa.column("id", sa.Uuid()),
    sa.column("status", sa.String()),
    sa.column("current_run_cycle_id", sa.Uuid()),
)
_cycle = sa.table(
    "task_run_cycle",
    sa.column("task_id", sa.Uuid()),
    sa.column("dataset_version_id", sa.Uuid()),
)


class RoundLink(NamedTuple):
    """A foreign key from a publication table to a dataset table."""

    table: str
    column: str
    parent: str
    name: str
    comment: str
    old_comment: str


ROUND_LINKS = (
    RoundLink(
        table="task_run_cycle",
        column="dataset_version_id",
        parent="dataset_version",
        name="fk_task_run_cycle_dataset_version_id_dataset_version",
        comment="Frozen dataset version the cycle publishes.",
        old_comment=(
            "Frozen dataset version the cycle publishes; no foreign key until the dataset "
            "tables land."
        ),
    ),
    RoundLink(
        table="task_run_item",
        column="dataset_item_id",
        parent="dataset_item",
        name="fk_task_run_item_dataset_item_id_dataset_item",
        comment="Public dataset item placed in the run.",
        old_comment="Public dataset item; no foreign key until the dataset tables land.",
    ),
)

PROTECTED_TABLES = (
    "dataset_version",
    "dataset_import_batch",
    "dataset_item",
    "dataset_item_private",
)

SEALED_MESSAGE = "a sealed dataset version never changes"
MOVED_MESSAGE = "dataset rows never change their identifier or parent"

# --- PostgreSQL ------------------------------------------------------------------------

_POSTGRES_VERSION_FUNCTION = f"""
CREATE FUNCTION dataset_version_protect_sealed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.state = 'sealed' THEN
            RAISE EXCEPTION '{SEALED_MESSAGE}' USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF OLD.state = 'sealed' THEN
        RAISE EXCEPTION '{SEALED_MESSAGE}' USING ERRCODE = 'restrict_violation';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    IF NEW.id <> OLD.id OR NEW.dataset_id <> OLD.dataset_id THEN
        RAISE EXCEPTION '{MOVED_MESSAGE}' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END;
$$
"""

_POSTGRES_TRUNCATE_FUNCTION = """
CREATE FUNCTION dataset_reject_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'dataset tables cannot be truncated' USING ERRCODE = 'restrict_violation';
END;
$$
"""


def _postgres_child_function(table: str, parent: str, moved: str, version_of_parent: str) -> str:
    """Return the trigger function of a table below ``dataset_version``.

    Args:
        table: The protected table.
        parent: Its column that points at the parent row.
        moved: Condition that is true when an update changes the identifier or the parent.
        version_of_parent: ``FROM ... WHERE`` that finds the version ``v`` of ``parent_id``.
    """
    return f"""
CREATE FUNCTION {table}_protect_sealed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    parent_id uuid;
    version_state text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        parent_id = OLD.{parent};
    ELSE
        parent_id = NEW.{parent};
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF {moved} THEN
            RAISE EXCEPTION '{MOVED_MESSAGE}' USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;
    SELECT v.state INTO version_state {version_of_parent} FOR SHARE OF v;
    IF version_state IS NULL THEN
        RAISE EXCEPTION 'the parent dataset row does not exist'
            USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF version_state = 'sealed' THEN
        RAISE EXCEPTION '{SEALED_MESSAGE}' USING ERRCODE = 'restrict_violation';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$
"""


POSTGRES_UPGRADE = (
    _POSTGRES_VERSION_FUNCTION,
    _postgres_child_function(
        "dataset_import_batch",
        "dataset_version_id",
        "NEW.id <> OLD.id OR NEW.dataset_version_id <> OLD.dataset_version_id",
        "FROM dataset_version v WHERE v.id = parent_id",
    ),
    _postgres_child_function(
        "dataset_item",
        "dataset_import_batch_id",
        "NEW.id <> OLD.id OR NEW.dataset_import_batch_id <> OLD.dataset_import_batch_id",
        "FROM dataset_import_batch b JOIN dataset_version v ON v.id = b.dataset_version_id"
        " WHERE b.id = parent_id",
    ),
    _postgres_child_function(
        "dataset_item_private",
        "dataset_item_id",
        "NEW.dataset_item_id <> OLD.dataset_item_id",
        "FROM dataset_item i JOIN dataset_import_batch b ON b.id = i.dataset_import_batch_id"
        " JOIN dataset_version v ON v.id = b.dataset_version_id WHERE i.id = parent_id",
    ),
    _POSTGRES_TRUNCATE_FUNCTION,
    *(
        statement
        for table in PROTECTED_TABLES
        for statement in (
            f"CREATE TRIGGER {table}_protect_sealed BEFORE INSERT OR UPDATE OR DELETE ON {table}"
            f" FOR EACH ROW EXECUTE FUNCTION {table}_protect_sealed()",
            f"CREATE TRIGGER {table}_reject_truncate BEFORE TRUNCATE ON {table}"
            " FOR EACH STATEMENT EXECUTE FUNCTION dataset_reject_truncate()",
        )
    ),
)

POSTGRES_DOWNGRADE = (
    *(
        f"DROP TRIGGER {table}_{suffix} ON {table}"
        for table in PROTECTED_TABLES
        for suffix in ("reject_truncate", "protect_sealed")
    ),
    "DROP FUNCTION dataset_reject_truncate()",
    *(f"DROP FUNCTION {table}_protect_sealed()" for table in PROTECTED_TABLES),
)

# --- SQLite ----------------------------------------------------------------------------

SEALED_VERSION = "SELECT 1 FROM dataset_version v WHERE v.state = 'sealed' AND {row}"
SEALED_BATCH = (
    "SELECT 1 FROM dataset_import_batch b JOIN dataset_version v ON v.id = b.dataset_version_id"
    " WHERE v.state = 'sealed' AND {row}"
)
SEALED_ITEM = (
    "SELECT 1 FROM dataset_item i JOIN dataset_import_batch b"
    " ON b.id = i.dataset_import_batch_id JOIN dataset_version v ON v.id = b.dataset_version_id"
    " WHERE v.state = 'sealed' AND {row}"
)
SEALED_PRIVATE = (
    "SELECT 1 FROM dataset_item_private p JOIN dataset_item i ON i.id = p.dataset_item_id"
    " JOIN dataset_import_batch b ON b.id = i.dataset_import_batch_id"
    " JOIN dataset_version v ON v.id = b.dataset_version_id"
    " WHERE v.state = 'sealed' AND {row}"
)


def _sqlite_trigger(table: str, event: str, refused: Sequence[str]) -> str:
    """Return a ``BEFORE`` trigger that aborts when any condition of ``refused`` holds."""
    return (
        f"CREATE TRIGGER {table}_protect_sealed_{event.lower()} BEFORE {event} ON {table}"
        f" WHEN {' OR '.join(refused)}"
        f" BEGIN SELECT RAISE(ABORT, '{SEALED_MESSAGE}, and its rows never move'); END"
    )


def _sqlite_child_triggers(
    table: str, key: str, parent: str, sealed_parent: str, sealed_row: str
) -> tuple[str, ...]:
    """Return the three triggers of a table below ``dataset_version``.

    Args:
        table: The protected table.
        key: Its primary key column.
        parent: Its column that points at the parent row; may be the key itself.
        sealed_parent: Query for a sealed parent, with ``{row}`` standing for its identifier.
        sealed_row: Query for a sealed row of ``table`` that an insert would replace.
    """
    return (
        _sqlite_trigger(
            table,
            "INSERT",
            (
                f"EXISTS ({sealed_parent.format(row=f'NEW.{parent}')})",
                f"EXISTS ({sealed_row})",
            ),
        ),
        _sqlite_trigger(
            table,
            "UPDATE",
            (
                f"NEW.{key} IS NOT OLD.{key}",
                f"NEW.{parent} IS NOT OLD.{parent}",
                "NEW.rowid IS NOT OLD.rowid",
                f"EXISTS ({sealed_parent.format(row=f'OLD.{parent}')})",
            ),
        ),
        _sqlite_trigger(
            table, "DELETE", (f"EXISTS ({sealed_parent.format(row=f'OLD.{parent}')})",)
        ),
    )


_SAME_VERSION_NUMBER = "(v.dataset_id = NEW.dataset_id AND v.version_no = NEW.version_no)"
_REPLACED_VERSION = f"(v.id = NEW.id OR v.rowid = NEW.rowid OR {_SAME_VERSION_NUMBER})"

SQLITE_UPGRADE = (
    _sqlite_trigger(
        "dataset_version",
        "INSERT",
        (
            "NEW.state = 'sealed'",
            f"EXISTS ({SEALED_VERSION.format(row=_REPLACED_VERSION)})",
        ),
    ),
    _sqlite_trigger(
        "dataset_version",
        "UPDATE",
        (
            "OLD.state = 'sealed'",
            "NEW.id IS NOT OLD.id",
            "NEW.dataset_id IS NOT OLD.dataset_id",
            "NEW.rowid IS NOT OLD.rowid",
            f"EXISTS ({SEALED_VERSION.format(row=_SAME_VERSION_NUMBER)})",
        ),
    ),
    _sqlite_trigger("dataset_version", "DELETE", ("OLD.state = 'sealed'",)),
    *_sqlite_child_triggers(
        "dataset_import_batch",
        "id",
        "dataset_version_id",
        SEALED_VERSION.replace("{row}", "v.id = {row}"),
        SEALED_BATCH.format(row="(b.id = NEW.id OR b.rowid = NEW.rowid)"),
    ),
    *_sqlite_child_triggers(
        "dataset_item",
        "id",
        "dataset_import_batch_id",
        SEALED_BATCH.replace("{row}", "b.id = {row}"),
        SEALED_ITEM.format(row="(i.id = NEW.id OR i.rowid = NEW.rowid)"),
    ),
    *_sqlite_child_triggers(
        "dataset_item_private",
        "dataset_item_id",
        "dataset_item_id",
        SEALED_ITEM.replace("{row}", "i.id = {row}"),
        SEALED_PRIVATE.format(row="p.rowid = NEW.rowid"),
    ),
)

SQLITE_DOWNGRADE = tuple(
    f"DROP TRIGGER {table}_protect_sealed_{event}"
    for table in PROTECTED_TABLES
    for event in ("insert", "update", "delete")
)


def _dialect() -> str:
    """Return ``postgresql`` or ``sqlite``; works online and with ``--sql``."""
    name = op.get_context().dialect.name
    if name not in {"postgresql", "sqlite"}:
        raise NotImplementedError(f"dataset triggers are not written for {name}")
    return name


def _create_tables() -> None:
    """Create the five tables, parents first, and the index of the single draft."""
    op.create_table(
        "dataset",
        sa.Column(
            "id",
            sa.Uuid(),
            nullable=False,
            comment="Dataset identifier; never edited.",
        ),
        sa.Column(
            "created_by_user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that created the dataset; never changes.",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the dataset was created (UTC).",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_dataset")),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("fk_dataset_created_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        comment="Datasets; the content lives in their versions.",
    )
    op.create_table(
        "dataset_version",
        sa.Column(
            "id",
            sa.Uuid(),
            nullable=False,
            comment="Dataset version identifier.",
        ),
        sa.Column(
            "dataset_id",
            sa.Uuid(),
            nullable=False,
            comment="Dataset the version belongs to; never changes.",
        ),
        sa.Column(
            "version_no",
            sa.Integer(),
            nullable=False,
            comment="Version number within the dataset; starts at 1 and only goes up.",
        ),
        sa.Column(
            "parent_version_id",
            sa.Uuid(),
            nullable=True,
            comment="Version this one was made from, in the same dataset; NULL for the first.",
        ),
        sa.Column(
            "state",
            sa.String(length=16),
            nullable=False,
            comment="draft or sealed; a sealed version never goes back to draft.",
        ),
        sa.Column(
            "content_digest",
            sa.CHAR(length=64),
            nullable=True,
            comment="Keyed digest of the whole snapshot; set when sealing, NULL in a draft.",
        ),
        sa.Column(
            "digest_salt",
            sa.CHAR(length=64),
            nullable=False,
            comment="Random hex input of content_digest; never returned, logged or audited.",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the version was created (UTC).",
        ),
        sa.Column(
            "sealed_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the version was sealed (UTC); NULL in a draft.",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_dataset_version")),
        sa.UniqueConstraint(
            "dataset_id", "version_no", name="uq_dataset_version_dataset_id_version_no"
        ),
        sa.UniqueConstraint("dataset_id", "id", name="uq_dataset_version_dataset_id_id"),
        sa.ForeignKeyConstraint(
            ["dataset_id"],
            ["dataset.id"],
            name=op.f("fk_dataset_version_dataset_id_dataset"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["dataset_id", "parent_version_id"],
            ["dataset_version.dataset_id", "dataset_version.id"],
            name="fk_dataset_version_parent_version",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint("version_no >= 1", name=op.f("ck_dataset_version_version_no_positive")),
        sa.CheckConstraint(
            "parent_version_id <> id", name=op.f("ck_dataset_version_parent_not_self")
        ),
        sa.CheckConstraint(
            "state IN ('draft', 'sealed')", name=op.f("ck_dataset_version_state_allowed")
        ),
        sa.CheckConstraint(
            "(state = 'draft' AND content_digest IS NULL AND sealed_at IS NULL)"
            " OR (state = 'sealed' AND content_digest IS NOT NULL AND sealed_at IS NOT NULL)",
            name=op.f("ck_dataset_version_sealed_fields_together"),
        ),
        comment="Complete dataset snapshots; a sealed one can never change again.",
    )
    op.create_index(
        "ix_dataset_version_dataset_id_draft",
        "dataset_version",
        ["dataset_id"],
        unique=True,
        postgresql_where=sa.text("state = 'draft'"),
        sqlite_where=sa.text("state = 'draft'"),
    )
    op.create_table(
        "dataset_import_batch",
        sa.Column(
            "id",
            sa.Uuid(),
            nullable=False,
            comment="Import batch identifier.",
        ),
        sa.Column(
            "dataset_version_id",
            sa.Uuid(),
            nullable=False,
            comment="Dataset version the file belongs to; never changes.",
        ),
        sa.Column(
            "source_ordinal",
            sa.Integer(),
            nullable=False,
            comment="Position of the file within the version; starts at 1.",
        ),
        sa.Column(
            "source_name",
            sa.String(),
            nullable=False,
            comment="Name of the source file.",
        ),
        sa.Column(
            "source_byte_size",
            sa.Integer(),
            nullable=False,
            comment="Size of the source file in bytes.",
        ),
        sa.Column(
            "source_digest",
            sa.CHAR(length=64),
            nullable=False,
            comment="Keyed digest of the source file, taken at import; not a plain SHA-256.",
        ),
        sa.Column(
            "source_digest_salt",
            sa.CHAR(length=64),
            nullable=False,
            comment="Random hex input of source_digest; never returned, logged or audited.",
        ),
        sa.Column(
            "source_ref",
            sa.Text(),
            nullable=False,
            comment="Restricted storage key of the source file; never shown to anyone.",
        ),
        sa.Column(
            "record_path",
            sa.String(),
            nullable=False,
            comment="Where the records are in the file: $ or an RFC 6901 pointer.",
        ),
        sa.Column(
            "preprocessing_version",
            sa.String(),
            nullable=False,
            comment="Version of the reading rules that produced the items.",
        ),
        sa.Column(
            "item_count",
            sa.Integer(),
            nullable=False,
            comment="Records accepted from the file; 0 for a file without records.",
        ),
        sa.Column(
            "classification_manifest",
            sa.JSON(),
            nullable=False,
            comment="Which columns are public, answer, split or otherwise protected; no values.",
        ),
        sa.Column(
            "content_digests",
            sa.JSON(),
            nullable=False,
            comment="Keyed digests of the public, protected and other content, checked on sealing.",
        ),
        sa.Column(
            "review_outcome",
            sa.String(length=32),
            nullable=False,
            comment="Outcome of the personal data review of the file.",
        ),
        sa.Column(
            "review_basis",
            sa.String(length=500),
            nullable=False,
            comment="Reasons given for the review outcome; 1 to 500 characters.",
        ),
        sa.Column(
            "review_evidence",
            sa.JSON(),
            nullable=True,
            comment="Stored supporting document of the review; NULL when none was attached.",
        ),
        sa.Column(
            "reviewed_by_user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that submitted the review; never changes.",
        ),
        sa.Column(
            "reviewed_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the review was submitted (UTC).",
        ),
        sa.Column(
            "missing_answer_count",
            sa.Integer(),
            nullable=False,
            comment="Test records without an answer; restricted, it tells the test set.",
        ),
        sa.Column(
            "missing_answer_rows",
            sa.JSON(),
            nullable=False,
            comment="Row numbers of the first of those records; restricted, never listed.",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the file was imported (UTC).",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_dataset_import_batch")),
        sa.UniqueConstraint(
            "dataset_version_id",
            "source_ordinal",
            name="uq_dataset_import_batch_version_id_source_ordinal",
        ),
        sa.ForeignKeyConstraint(
            ["dataset_version_id"],
            ["dataset_version.id"],
            name=op.f("fk_dataset_import_batch_dataset_version_id_dataset_version"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by_user_id"],
            ["users.id"],
            name=op.f("fk_dataset_import_batch_reviewed_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "source_ordinal >= 1", name=op.f("ck_dataset_import_batch_source_ordinal_positive")
        ),
        sa.CheckConstraint(
            "source_byte_size >= 0",
            name=op.f("ck_dataset_import_batch_source_byte_size_nonnegative"),
        ),
        sa.CheckConstraint(
            "item_count >= 0", name=op.f("ck_dataset_import_batch_item_count_nonnegative")
        ),
        sa.CheckConstraint(
            "review_outcome IN ('no_sensitive_content', 'sensitive_fields_protected',"
            " 'deidentified_before_upload')",
            name=op.f("ck_dataset_import_batch_review_outcome_allowed"),
        ),
        sa.CheckConstraint(
            "length(review_basis) >= 1 AND length(review_basis) <= 500",
            name=op.f("ck_dataset_import_batch_review_basis_length"),
        ),
        sa.CheckConstraint(
            "missing_answer_count >= 0",
            name=op.f("ck_dataset_import_batch_missing_answer_count_nonnegative"),
        ),
        comment="Accepted source files of a dataset version, one row per file.",
    )
    op.create_table(
        "dataset_item",
        sa.Column(
            "id",
            sa.Uuid(),
            nullable=False,
            comment="Dataset item identifier.",
        ),
        sa.Column(
            "dataset_import_batch_id",
            sa.Uuid(),
            nullable=False,
            comment="Import batch the record came from; never changes.",
        ),
        sa.Column(
            "source_row_no",
            sa.Integer(),
            nullable=False,
            comment="Position of the record in the source file; starts at 1.",
        ),
        sa.Column(
            "public_payload",
            sa.JSON(),
            nullable=False,
            comment="Values of the public columns only, as an object keyed by column name.",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the item was written (UTC).",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_dataset_item")),
        sa.UniqueConstraint(
            "dataset_import_batch_id",
            "source_row_no",
            name="uq_dataset_item_import_batch_id_source_row_no",
        ),
        sa.ForeignKeyConstraint(
            ["dataset_import_batch_id"],
            ["dataset_import_batch.id"],
            name=op.f("fk_dataset_item_dataset_import_batch_id_dataset_import_batch"),
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "source_row_no >= 1", name=op.f("ck_dataset_item_source_row_no_positive")
        ),
        comment="Public part of the dataset records, one row per accepted record.",
    )
    op.create_table(
        "dataset_item_private",
        sa.Column(
            "dataset_item_id",
            sa.Uuid(),
            nullable=False,
            comment="Item the protected values belong to; one row per item.",
        ),
        sa.Column(
            "declared_split",
            sa.String(length=16),
            nullable=True,
            comment="Split the source declares: train, validation or test; NULL when it has none.",
        ),
        sa.Column(
            "hidden_answer",
            sa.JSON(),
            nullable=True,
            comment="Ground-truth answer keyed by column name; NULL when no answer is given.",
        ),
        sa.Column(
            "protected_payload",
            sa.JSON(),
            nullable=True,
            comment="Protected values that are not answers, keyed by column name; NULL when none.",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the row was written (UTC).",
        ),
        sa.PrimaryKeyConstraint("dataset_item_id", name=op.f("pk_dataset_item_private")),
        sa.ForeignKeyConstraint(
            ["dataset_item_id"],
            ["dataset_item.id"],
            name=op.f("fk_dataset_item_private_dataset_item_id_dataset_item"),
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "declared_split IN ('train', 'validation', 'test')",
            name=op.f("ck_dataset_item_private_declared_split_allowed"),
        ),
        comment="Protected part of the dataset records; read by authorised scoring only.",
    )


def _run_pending_checks() -> None:
    """Run deferred checks now, because PostgreSQL alters no table that still has some.

    ``alembic upgrade`` runs every revision in one transaction, and the one below updates
    ``task``: a row written twice in a transaction queues the checks of all its deferred
    foreign keys. SQLite has no such restriction.
    """
    if _dialect() == "postgresql":
        op.execute("SET CONSTRAINTS ALL IMMEDIATE")
        op.execute("SET CONSTRAINTS ALL DEFERRED")


def _bind_tasks() -> None:
    """Add ``task.dataset_version_id`` and give a version to one task at most."""
    _run_pending_checks()
    dialect = op.get_context().dialect
    references = "REFERENCES dataset_version (id) ON DELETE RESTRICT"
    op.execute(
        f"ALTER TABLE task ADD COLUMN dataset_version_id {sa.Uuid().compile(dialect=dialect)} "
        f"CONSTRAINT {TASK_FK} {references} "
        f"/* CONSTRAINT {TASK_FK} FOREIGN KEY (dataset_version_id) {references} */"
    )
    if dialect.name == "postgresql":
        op.alter_column(
            "task",
            "dataset_version_id",
            existing_type=sa.Uuid(),
            existing_nullable=True,
            comment=TASK_COLUMN_COMMENT,
        )
    op.create_index(TASK_INDEX, "task", ["dataset_version_id"], unique=True)


def _clear_stand_in_rounds() -> None:
    """Delete what the stand-in dataset published, or stop before anything is changed.

    Every cycle has to be one the stand-in made: a round that names a dataset nobody
    imported cannot get a foreign key, and a round nobody recognises must not be deleted.
    """
    pairs = op.get_bind().execute(sa.select(_cycle.c.task_id, _cycle.c.dataset_version_id)).all()
    if not pairs:
        return
    if _dialect() == "postgresql":
        raise RuntimeError(
            f"there are {len(pairs)} publication cycle(s), which cannot come from the stand-in "
            f"dataset on PostgreSQL; revision {revision} deletes none of them. Restore the "
            "backup taken before the upgrade and report this."
        )
    unknown = sum(version != uuid.uuid5(STAND_IN_NAMESPACE, str(task)) for task, version in pairs)
    if unknown:
        raise RuntimeError(
            f"{unknown} of {len(pairs)} publication cycle(s) were not made by the stand-in "
            f"dataset; revision {revision} deletes none of them. Stay on the previous version "
            "and report this, or delete those tasks' published rounds yourself after a backup."
        )
    for name in ROUND_TABLES:
        op.execute(sa.delete(sa.table(name)))
    tasks = {task for task, _ in pairs}
    for task in tasks:
        op.execute(
            _task.update()
            .where(_task.c.id == task)
            .values(status="draft", current_run_cycle_id=None)
        )
    op.execute(sa.delete(_cycle))
    logger.info(
        "deleted %d publication cycle(s) of the stand-in dataset; %d task(s) are drafts again",
        len(pairs),
        len(tasks),
    )


def _link_rounds() -> None:
    """Point the published cycles and items at the dataset tables; both tables are empty.

    SQLite can only do this by rebuilding the two tables, which keeps their other
    constraints, names and indexes.
    """
    for link in ROUND_LINKS:
        with op.batch_alter_table(link.table) as batch:
            batch.alter_column(link.column, existing_type=sa.Uuid(), comment=link.comment)
            batch.create_foreign_key(
                link.name, link.parent, [link.column], ["id"], ondelete="RESTRICT"
            )


def _unlink_rounds() -> None:
    """Drop the two foreign keys; without datasets there is no row in either table."""
    for link in reversed(ROUND_LINKS):
        with op.batch_alter_table(link.table) as batch:
            batch.drop_constraint(link.name, type_="foreignkey")
            batch.alter_column(link.column, existing_type=sa.Uuid(), comment=link.old_comment)


def _stop_when_datasets_exist() -> None:
    """Raise when ``dataset`` has rows; sealed versions must not be deleted."""
    count = op.get_bind().execute(sa.select(sa.func.count()).select_from(sa.table("dataset")))
    rows = count.scalar_one()
    if rows:
        raise RuntimeError(
            f"there are {rows} dataset(s); downgrade of revision {revision} would delete them "
            "with their versions, items and answers, and sealed versions must be kept. "
            "Restore the backup taken before the upgrade, or stay on the current revision."
        )


def upgrade() -> None:
    """Clear the stand-in's rounds, create the dataset tables and link what uses them."""
    _clear_stand_in_rounds()
    _create_tables()
    for statement in POSTGRES_UPGRADE if _dialect() == "postgresql" else SQLITE_UPGRADE:
        op.execute(statement)
    _bind_tasks()
    _link_rounds()


def downgrade() -> None:
    """Drop everything ``upgrade`` made; stops while any dataset exists."""
    _stop_when_datasets_exist()
    _run_pending_checks()
    _unlink_rounds()
    op.drop_index(TASK_INDEX, table_name="task")
    op.drop_column("task", "dataset_version_id")
    for statement in POSTGRES_DOWNGRADE if _dialect() == "postgresql" else SQLITE_DOWNGRADE:
        op.execute(statement)
    op.drop_table("dataset_item_private")
    op.drop_table("dataset_item")
    op.drop_table("dataset_import_batch")
    op.drop_index("ix_dataset_version_dataset_id_draft", table_name="dataset_version")
    op.drop_table("dataset_version")
    op.drop_table("dataset")
