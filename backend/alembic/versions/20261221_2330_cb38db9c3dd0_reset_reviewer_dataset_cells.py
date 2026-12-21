"""reset reviewer dataset cells

Data fix with no schema change (data-table-dictionary §三 ``admin``; sidebar-task-role-disable
design D2). The reviewer's three dataset-analysis cells (``dataset.stats.view``,
``dataset.quality.view``, ``dataset.ingestion.view``) are fixed off from this release on,
because dataset analysis is a project leader's entry, but the initial matrix stored them on,
and a matrix holding one of them on is refused as a whole when it is read. This revision
turns every one of those three cells that is stored on to off, and stamps its
``updated_at`` with the upgrade time.

Only those three cells are touched, and only the reviewer's: the project leader's cells and
every other row stay as they are. A missing row is not added, and other damage (an unknown
key, a wrong layer, a changed platform fixed cell, a cell the earlier ceiling fix handles)
is left for the read to refuse. When at least one cell changed, the matrix version goes up
by one, so an editor opened before the upgrade gets a version conflict instead of
overwriting; when none changed, the version and every timestamp stay as they are. No audit
event is written: this is a deployment step, not an administrator's action. A missing
version row is left missing.

The cell list is a literal here, not read from the permission registry, so this deployed
file never follows later application changes. Both tables are declared with ``sa.table()``,
and values and the WHERE conditions go through bound parameters, so the same statements run
on SQLite and PostgreSQL. Everything runs inside the transaction Alembic opens for the
upgrade.

Data loss: the values stored on are overwritten and not kept; ``downgrade`` does not
restore them (see ``downgrade``).

Revision ID: cb38db9c3dd0
Revises: 4ae0a68be1b3
Create Date: 2026-12-21 23:30:00.000000
"""

import logging
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "cb38db9c3dd0"
down_revision: str | Sequence[str] | None = "4ae0a68be1b3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

logger = logging.getLogger("alembic.runtime.migration")

REVIEWER_DATASET_CELLS: tuple[tuple[str, str], ...] = (
    ("reviewer", "dataset.stats.view"),
    ("reviewer", "dataset.quality.view"),
    ("reviewer", "dataset.ingestion.view"),
)
"""The task-layer ``(role_key, permission_key)`` cells that move outside the ceiling."""

_PERMISSIONS = sa.table(
    "admin_role_permission",
    sa.column("role_type", sa.String),
    sa.column("role_key", sa.String),
    sa.column("permission_key", sa.String),
    sa.column("allowed", sa.Boolean),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)
_VERSION = sa.table(
    "admin_role_permission_version",
    sa.column("id", sa.SmallInteger),
    sa.column("version", sa.Integer),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)


def upgrade() -> None:
    """Turn off the reviewer's stored-on dataset cells; bump the version if any changed."""
    bind = op.get_bind()
    now = datetime.now(UTC)
    changed = 0
    for role_key, permission_key in REVIEWER_DATASET_CELLS:
        result = bind.execute(
            sa.update(_PERMISSIONS)
            .where(
                _PERMISSIONS.c.role_type == "task",
                _PERMISSIONS.c.role_key == role_key,
                _PERMISSIONS.c.permission_key == permission_key,
                _PERMISSIONS.c.allowed.is_(True),
            )
            .values(allowed=False, updated_at=now)
        )
        changed += result.rowcount
    if changed == 0:
        return
    bind.execute(
        sa.update(_VERSION)
        .where(_VERSION.c.id == 1)
        .values(version=_VERSION.c.version + 1, updated_at=now)
    )
    logger.info("roleMatrix=reviewer_dataset_cells_reset cells=%d", changed)


def downgrade() -> None:
    """Do nothing: the values ``upgrade`` turned off are not restored.

    The values stored before the upgrade were not kept, and authorization treats these
    cells as off anyway, so putting them back would only recreate a stored matrix that role
    settings refuses to load. The step itself succeeds, so a downgrade past this revision
    is not blocked.
    """
