"""add item search text and the index of own events

Creates ``task_item_search_text`` (data-table-dictionary §六; annotator-list-view D2, D7): what
the search of the annotation list compares for one dataset item under one configuration version.
Six columns; a composite primary key that starts with the item, because deleting a dataset's
items looks for each of them here; an index on the version and the item, which
tells the items that have a text without reading one; two cascading foreign keys; a CHECK
that the number of a summary and its kind come together.

The table is created empty. The one thing that is added to a table that exists is an index of
``annotation_history_event`` (§七): the last action in an annotator's list is looked up among his
own events, and without it the time would tell how much others did with his items. No row is
changed. What was published before is
filled in by ``python -m app.scripts.fill_search_texts``, which runs after every upgrade.

SQLite commits a ``CREATE TABLE`` at once, so an upgrade that was killed may leave the table
behind while the database names the revision before. The upgrade drops it first, and the index
likewise; the table can only hold derived texts. The downgrade takes what is already gone. Its
raw DML (backend-agent-rules B5, exception 3) matches no row and only makes the SQLite driver
open the transaction, as ``c6f2a9d41b73`` does, so that the table comes back when a revision
below refuses to step down. Both directions can be repeated. The revision depends on its parent only through the referenced
tables, so it can be re-parented.

Data loss: none. The downgrade drops derived texts, which the command makes again.

Revision ID: d1a7c4e90b35
Revises: c3f1a9d07e52
Create Date: 2026-12-24 12:10:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d1a7c4e90b35"
down_revision: str | Sequence[str] | None = "c3f1a9d07e52"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "task_item_search_text"
HISTORY = "annotation_history_event"
OWN_EVENTS = "ix_annotation_history_event_assignment_actor_event_no"


def upgrade() -> None:
    """Create the empty ``task_item_search_text`` and the index of own events."""
    if op.get_context().dialect.name == "sqlite":
        op.drop_index(OWN_EVENTS, HISTORY, if_exists=True)
        op.drop_table(TABLE, if_exists=True)
    op.create_table(
        TABLE,
        sa.Column(
            "dataset_item_id",
            sa.Uuid(),
            nullable=False,
            comment="Public dataset item the text belongs to.",
        ),
        sa.Column(
            "config_version_id",
            sa.Uuid(),
            nullable=False,
            comment="Configuration version whose rules made the text.",
        ),
        sa.Column(
            "search_text",
            sa.Text(),
            nullable=False,
            comment="Searchable texts, A to Z in lower case, separated by U+001E.",
        ),
        sa.Column(
            "named_by_id",
            sa.Boolean(),
            nullable=False,
            comment="Whether lists show the items by their id; the same for the whole version.",
        ),
        sa.Column(
            "summary_count",
            sa.Integer(),
            nullable=True,
            comment="Number in the summary when it is a count; NULL when it is a text.",
        ),
        sa.Column(
            "summary_count_kind",
            sa.String(length=16),
            nullable=True,
            comment="What the number counts: items or fields; NULL without a number.",
        ),
        sa.CheckConstraint(
            "(summary_count IS NULL AND summary_count_kind IS NULL) OR (summary_count IS NOT NULL "
            "AND summary_count_kind IS NOT NULL AND summary_count_kind IN ('items', 'fields'))",
            name=op.f("ck_task_item_search_text_summary_count_pair"),
        ),
        sa.ForeignKeyConstraint(
            ["config_version_id"],
            ["task_config_version.id"],
            name=op.f("fk_task_item_search_text_config_version_id_task_config_version"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["dataset_item_id"],
            ["dataset_item.id"],
            name="fk_task_item_search_text_dataset_item_id_dataset_item",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "dataset_item_id", "config_version_id", name=op.f("pk_task_item_search_text")
        ),
        comment="Prepared search text of dataset items; one row per version and item.",
    )
    op.create_index(
        "ix_task_item_search_text_config_version_id_dataset_item_id",
        TABLE,
        ["config_version_id", "dataset_item_id"],
        unique=False,
    )
    op.create_index(
        OWN_EVENTS, HISTORY, ["assignment_id", "actor_membership_id", "event_no"], unique=False
    )


def downgrade() -> None:
    """Drop the index and the table with its derived texts; nothing else is touched."""
    op.execute("DELETE FROM task_config_version WHERE 1 = 0")
    op.drop_index(OWN_EVENTS, HISTORY, if_exists=True)
    op.drop_table(TABLE, if_exists=True)
