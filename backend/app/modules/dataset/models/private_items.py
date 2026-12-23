"""ORM model of the protected part of a dataset record (``dataset_item_private``).

This is where Hard Rule 6 lands in the data layer. The class is not exported from the
``models`` package, and only the private item repository may import this module.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, CheckConstraint, ForeignKey, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.modules.dataset.value_sets import DECLARED_SPLITS

__all__ = ["DatasetItemPrivate"]


class DatasetItemPrivate(Base):
    """The declared split, the hidden answer and the other protected values of one item.

    The primary key is the item itself, so an item has at most one private row; that it has
    one is checked before sealing. Only authorised scoring may read the values, and no query
    that serves a request may join this table. The JSON columns are ``json`` on PostgreSQL,
    not ``jsonb``, which refuses ``U+0000`` and rewrites numbers. Triggers refuse every
    change once the version is sealed, and a row never moves to another item.
    """

    __tablename__ = "dataset_item_private"
    __table_args__ = (
        # Built from DECLARED_SPLITS; the text must stay equal to the migration's literal.
        CheckConstraint(
            "declared_split IN (" + ", ".join(f"'{split}'" for split in DECLARED_SPLITS) + ")",
            name="declared_split_allowed",
        ),
        {"comment": "Protected part of the dataset records; read by authorised scoring only."},
    )

    dataset_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("dataset_item.id", ondelete="RESTRICT"),
        primary_key=True,
        comment="Item the protected values belong to; one row per item.",
    )
    declared_split: Mapped[str | None] = mapped_column(
        String(16),
        comment="Split the source declares: train, validation or test; NULL when it has none.",
    )
    hidden_answer: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True),
        comment="Ground-truth answer keyed by column name; NULL when no answer is given.",
    )
    protected_payload: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True),
        comment="Protected values that are not answers, keyed by column name; NULL when none.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the row was written (UTC)."
    )
