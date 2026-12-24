"""add task export tables

Creates ``task_export`` and ``task_export_run`` (data-table-dictionary §八; export-files design D14,
D15): one export of a task with what was asked for and where its file is, and the runs it covers in
their order. Both tables are created empty, with the same columns, names and rules on SQLite and
PostgreSQL. ``conditions_snapshot`` is ``json`` and not ``jsonb``, which would sort the keys and
rewrite the numbers. No existing table is rebuilt or touched and no data is written.

The upgrade does not look at the storage. The downgrade does: a file whose reference was never
committed has no row, and once the tables are gone nothing would ever delete it. So it stops while
there is an export, or any file or batch below ``task-export`` in ``UPLOAD_STORAGE_ROOT``, or when
the storage cannot be read. It has to run where the storage is mounted, which is the ``backend``
container and not ``migrate``.

The downgrade deletes the rows first, although there are none: on SQLite only a data statement opens
the transaction (raw DML, backend-agent-rules B5, exception 1). Without it the tables would stay
dropped when a revision below refuses to step down, while the database still names this revision.
This revision depends on its parent only through the referenced tables, so it can be re-parented.

Data loss: none on upgrade, and none on downgrade, which stops instead.

Revision ID: 671e782c4693
Revises: d8b4f6a21c95
Create Date: 2026-12-24 17:52:40.455607
"""

import os
import stat
from collections.abc import Iterator, Sequence
from pathlib import Path

import sqlalchemy as sa
from alembic import context, op

# revision identifiers, used by Alembic.
revision: str = "671e782c4693"
down_revision: str | Sequence[str] | None = "d8b4f6a21c95"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


DEFAULT_STORAGE_ROOT = "./data/uploads"
"""What the application uses without ``UPLOAD_STORAGE_ROOT`` (``app.core.config``)."""

NAMESPACE = "task-export"
"""Where the files of the exports are stored, one directory per task and one per batch below it."""

HOW_TO_GO_ON = (
    "Stay on the current program: an older one does not know this revision and does not start. To "
    "step down, stop the API and the worker, "
)


def upgrade() -> None:
    """Create the two empty tables."""
    op.create_table(
        "task_export",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Export identifier."),
        sa.Column("task_id", sa.Uuid(), nullable=False, comment="Task that was exported."),
        sa.Column(
            "requested_by_user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that asked for it; every download is authorised anew.",
        ),
        sa.Column(
            "requested_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the request was accepted (UTC); an hour later it has failed.",
        ),
        sa.Column(
            "exported_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the results were read (UTC); set only when ready.",
        ),
        sa.Column(
            "completed_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When it became ready or failed (UTC); NULL while processing.",
        ),
        sa.Column(
            "status",
            sa.String(length=16),
            nullable=False,
            comment="Export status: processing, ready or failed.",
        ),
        sa.Column(
            "is_background",
            sa.Boolean(),
            nullable=False,
            comment="Whether a background job makes the file, not the request itself.",
        ),
        sa.Column(
            "export_format",
            sa.String(length=16),
            nullable=False,
            comment="Layout of the file: json or json-min.",
        ),
        sa.Column(
            "export_format_version",
            sa.Integer(),
            nullable=False,
            comment="Version of the file layout.",
        ),
        sa.Column(
            "conditions_version",
            sa.Integer(),
            nullable=False,
            comment="Version of the rules conditions_snapshot was checked with.",
        ),
        sa.Column(
            "conditions_snapshot",
            sa.JSON(none_as_null=True),
            nullable=False,
            comment="Conditions of the export as asked for; no name, Email or protected content.",
        ),
        sa.Column(
            "scope_type",
            sa.String(length=16),
            nullable=False,
            comment="What was exported: task (all of it) or annotators (some).",
        ),
        sa.Column(
            "export_type",
            sa.String(length=16),
            nullable=False,
            comment="Whether filters applied: all or filtered.",
        ),
        sa.Column(
            "request_idempotency_key",
            sa.Uuid(),
            nullable=False,
            comment="Retry key of the request, so that sending it again makes one export.",
        ),
        sa.Column(
            "request_digest",
            sa.CHAR(length=64),
            nullable=False,
            comment="Hex SHA-256 of the request, to refuse a used key with new content.",
        ),
        sa.Column(
            "row_count",
            sa.Integer(),
            nullable=True,
            comment="Rows in the file; 0 is a valid export. NULL until ready.",
        ),
        sa.Column(
            "original_filename",
            sa.String(length=255),
            nullable=True,
            comment="Name every download gives the file; NULL until ready.",
        ),
        sa.Column(
            "artifact_ref",
            sa.String(length=65),
            nullable=True,
            comment="Private storage key of the file, no URL; NULL once it is deleted.",
        ),
        sa.Column(
            "artifact_sha256",
            sa.CHAR(length=64),
            nullable=True,
            comment="Hex SHA-256 of the file, checked before every download.",
        ),
        sa.Column(
            "artifact_size_bytes",
            sa.BigInteger(),
            nullable=True,
            comment="Size of the file in bytes; NULL until ready.",
        ),
        sa.Column(
            "expires_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the downloads end (UTC), 30 days after exported_at.",
        ),
        sa.Column(
            "source_deleted_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When a deleted source ended the downloads (UTC); written once.",
        ),
        sa.Column(
            "failure_code",
            sa.String(length=64),
            nullable=True,
            comment="Safe failure code; set only when failed, never a path or an answer.",
        ),
        sa.CheckConstraint(
            "(status = 'failed' AND failure_code IS NOT NULL) OR (status <> 'failed' AND "
            "failure_code IS NULL)",
            name=op.f("ck_task_export_failure_code_only_when_failed"),
        ),
        sa.CheckConstraint(
            "(status = 'processing' AND completed_at IS NULL) OR (status <> 'processing' AND "
            "completed_at IS NOT NULL)",
            name=op.f("ck_task_export_completed_at_with_status"),
        ),
        sa.CheckConstraint(
            "(status = 'ready' AND exported_at IS NOT NULL AND row_count IS NOT NULL AND "
            "original_filename IS NOT NULL AND artifact_sha256 IS NOT NULL AND "
            "artifact_size_bytes IS NOT NULL AND expires_at IS NOT NULL) OR (status <> 'ready' "
            "AND exported_at IS NULL AND row_count IS NULL AND original_filename IS NULL AND "
            "artifact_sha256 IS NULL AND artifact_size_bytes IS NULL AND expires_at IS NULL AND "
            "artifact_ref IS NULL)",
            name=op.f("ck_task_export_file_only_when_ready"),
        ),
        sa.CheckConstraint(
            "export_format IN ('json', 'json-min')",
            name=op.f("ck_task_export_export_format_allowed"),
        ),
        sa.CheckConstraint(
            "export_type IN ('all', 'filtered')", name=op.f("ck_task_export_export_type_allowed")
        ),
        sa.CheckConstraint(
            "scope_type IN ('task', 'annotators')", name=op.f("ck_task_export_scope_type_allowed")
        ),
        sa.CheckConstraint(
            "status IN ('processing', 'ready', 'failed')",
            name=op.f("ck_task_export_status_allowed"),
        ),
        sa.CheckConstraint(
            "artifact_size_bytes >= 0", name=op.f("ck_task_export_artifact_size_bytes_not_negative")
        ),
        sa.CheckConstraint(
            "conditions_version >= 1", name=op.f("ck_task_export_conditions_version_positive")
        ),
        sa.CheckConstraint(
            "expires_at > exported_at", name=op.f("ck_task_export_expires_after_exported")
        ),
        sa.CheckConstraint(
            "export_format_version >= 1", name=op.f("ck_task_export_export_format_version_positive")
        ),
        sa.CheckConstraint("row_count >= 0", name=op.f("ck_task_export_row_count_not_negative")),
        sa.ForeignKeyConstraint(
            ["requested_by_user_id"],
            ["users.id"],
            name=op.f("fk_task_export_requested_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["task_id"], ["task.id"], name=op.f("fk_task_export_task_id_task"), ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_export")),
        sa.UniqueConstraint("task_id", "id", name="uq_task_export_task_id_id"),
        sa.UniqueConstraint(
            "task_id",
            "requested_by_user_id",
            "request_idempotency_key",
            name="uq_task_export_task_id_requester_idempotency_key",
        ),
        comment="Exports of a task: the request, and where the stored file is; no content.",
    )
    op.create_table(
        "task_export_run",
        sa.Column("export_id", sa.Uuid(), nullable=False, comment="Export; one of the same task."),
        sa.Column(
            "run_id", sa.Uuid(), nullable=False, comment="Run it covers; one of the same task."
        ),
        sa.Column(
            "task_id",
            sa.Uuid(),
            nullable=False,
            comment="Task of both; scopes the two composite foreign keys.",
        ),
        sa.Column("position", sa.Integer(), nullable=False, comment="Place in the list, from 1."),
        sa.CheckConstraint("position >= 1", name=op.f("ck_task_export_run_position_positive")),
        sa.ForeignKeyConstraint(
            ["task_id", "export_id"],
            ["task_export.task_id", "task_export.id"],
            name="fk_task_export_run_task_export",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["task_id", "run_id"],
            ["task_run.task_id", "task_run.id"],
            name="fk_task_export_run_task_run",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("export_id", "run_id", name=op.f("pk_task_export_run")),
        sa.UniqueConstraint("export_id", "position", name="uq_task_export_run_export_id_position"),
        comment="Runs an export covers, in the order of the file.",
    )


def _stop_when_exports_exist() -> None:
    """Raise when ``task_export`` has rows; they and their files must not be lost."""
    count = op.get_bind().execute(sa.select(sa.func.count()).select_from(sa.table("task_export")))
    rows = count.scalar_one()
    if rows:
        raise RuntimeError(
            f"there are {rows} export(s); downgrade of revision {revision} would delete the "
            "records and leave their files behind for good. "
            f"{HOW_TO_GO_ON}delete the exports with their files, and only change the program after "
            "the downgrade. Or restore the backup taken before the upgrade."
        )


def _directory(path: Path) -> bool:
    """Return whether the directory is there; one that is unsafe raises ``OSError``."""
    try:
        info = path.lstat()
    except FileNotFoundError:
        return False
    if not stat.S_ISDIR(info.st_mode) or (os.name == "posix" and info.st_mode & 0o077):
        raise OSError
    return True


def _left_behind(namespace: Path) -> Iterator[str]:
    """Yield every batch of every task, stored completely or not; an empty directory is none."""
    with os.scandir(namespace) as owners:
        for owner in owners:
            if _directory(Path(owner.path)):
                with os.scandir(owner.path) as batches:
                    yield from (batch.name for batch in batches)


def _stop_when_files_exist() -> None:
    """Raise while the storage holds a batch of an export, or when nobody can tell."""
    given = context.config.attributes.get("upload_storage_root")
    root = Path(given or os.environ.get("UPLOAD_STORAGE_ROOT") or DEFAULT_STORAGE_ROOT)
    try:
        if not _directory(root):
            raise OSError
        namespace = root / NAMESPACE
        batches = sum(1 for _ in _left_behind(namespace)) if _directory(namespace) else 0
    except OSError:
        raise RuntimeError(
            f"the upload storage cannot be read, so nobody can tell whether downgrade of revision "
            f"{revision} would leave files of exports behind. Run it where UPLOAD_STORAGE_ROOT is "
            "mounted, in the backend container and not in migrate."
        ) from None
    if batches:
        raise RuntimeError(
            f"the upload storage holds {batches} batch(es) of export files without a record; after "
            f"downgrade of revision {revision} nothing would ever delete them. "
            f"{HOW_TO_GO_ON}delete what is below {NAMESPACE} in the storage, and run it again."
        )


def downgrade() -> None:
    """Drop the two tables; stops while an export or a file of one exists."""
    _stop_when_exports_exist()
    _stop_when_files_exist()
    op.execute("DELETE FROM task_export")
    op.drop_table("task_export_run")
    op.drop_table("task_export")
