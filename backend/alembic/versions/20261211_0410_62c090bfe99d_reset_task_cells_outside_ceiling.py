"""reset task cells outside ceiling

Data fix with no schema change (data-table-dictionary §三 ``admin``; role-ceiling-fixed-cells
design D3). The 23 task-layer cells outside the PRD ceiling (spec 06-02 §固定格不能改 第 6
條) are fixed off from this release on, but an older release let an administrator save
them on, and a matrix holding one of them on is refused as a whole when it is read. This
revision turns every one of those cells that is stored on to off, and stamps its
``updated_at`` with the upgrade time.

Only those 23 cells are touched. A missing row is not added (pending keys may lack rows),
and other damage (an unknown key, a wrong layer, a changed platform fixed cell) is left
for the read to refuse. When at least one cell changed, the matrix version goes up by one,
so an editor opened before the upgrade gets a version conflict instead of overwriting;
when none changed, the version and every timestamp stay as they are. No audit event is
written: this is a deployment step, not an administrator's action. A missing version row
is left missing.

The cell list is a literal here, not read from the permission registry, so this deployed
file never follows later application changes; ``tests/unit/test_ceiling_cells_migration_list.py``
reads it with ``ast`` and compares it with the registry's ceiling. Both tables are declared
with ``sa.table()``, and values and the WHERE conditions go through bound parameters, so the
same statements run on SQLite and PostgreSQL. Everything runs inside the transaction
Alembic opens for the upgrade.

Data loss: the values stored on are overwritten and not kept; ``downgrade`` does not
restore them (see ``downgrade``).

Revision ID: 62c090bfe99d
Revises: c5917723a094
Create Date: 2026-12-11 04:10:23.913322
"""

import logging
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "62c090bfe99d"
down_revision: str | Sequence[str] | None = "c5917723a094"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

logger = logging.getLogger("alembic.runtime.migration")

TASK_CELLS_OUTSIDE_CEILING: tuple[tuple[str, str], ...] = (
    ("annotator", "task.detail.view"),
    ("reviewer", "task.detail.edit"),
    ("annotator", "task.detail.edit"),
    ("reviewer", "task.members.manage"),
    ("annotator", "task.members.manage"),
    ("reviewer", "task.lifecycle.manage"),
    ("annotator", "task.lifecycle.manage"),
    ("reviewer", "task.delete"),
    ("annotator", "task.delete"),
    ("project_leader", "annotation.annotate"),
    ("reviewer", "annotation.annotate"),
    ("annotator", "annotation.review"),
    ("reviewer", "annotation.exception.resolve"),
    ("annotator", "annotation.exception.resolve"),
    ("reviewer", "annotation.dispute.adjudicate"),
    ("annotator", "annotation.dispute.adjudicate"),
    ("annotator", "dataset.stats.view"),
    ("annotator", "dataset.quality.view"),
    ("reviewer", "dataset.export"),
    ("annotator", "dataset.export"),
    ("annotator", "dataset.ingestion.view"),
    ("reviewer", "dataset.ingestion.create"),
    ("annotator", "dataset.ingestion.create"),
)
"""The task-layer ``(role_key, permission_key)`` cells outside the PRD ceiling, in display
order (spec 06-02 §固定格不能改 第 6 條): 15 of enabled keys and 8 of pending keys."""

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
    """Turn off every stored-on cell outside the ceiling; bump the version if any changed."""
    bind = op.get_bind()
    now = datetime.now(UTC)
    changed = 0
    for role_key, permission_key in TASK_CELLS_OUTSIDE_CEILING:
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
    logger.info("roleMatrix=ceiling_cells_reset cells=%d", changed)


def downgrade() -> None:
    """Do nothing: the values ``upgrade`` turned off are not restored.

    The values stored before the upgrade were not kept, and authorization treats every one
    of these cells as off anyway, so putting them back would only recreate a stored matrix
    that role settings refuses to load. The step itself succeeds, so a downgrade past this
    revision is not blocked.
    """
