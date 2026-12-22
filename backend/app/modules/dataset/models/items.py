"""ORM model of the public part of a dataset record (``dataset_item``)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, CheckConstraint, ForeignKey, Integer, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime

__all__ = ["DatasetItem"]


class DatasetItem(Base):
    """The public part of one record; its protected part is a row of another table.

    The unique key ``(dataset_import_batch_id, source_row_no)`` also serves the reads by
    batch. There is deliberately no relationship to the private row, so no loading option can
    bring an answer along (Hard Rule 6). ``public_payload`` is ``json`` on PostgreSQL, not
    ``jsonb``, which refuses ``U+0000`` and rewrites numbers. Triggers refuse every change
    once the version is sealed, and an item never moves to another batch.
    """

    __tablename__ = "dataset_item"
    __table_args__ = (
        UniqueConstraint(
            "dataset_import_batch_id",
            "source_row_no",
            name="uq_dataset_item_import_batch_id_source_row_no",
        ),
        CheckConstraint("source_row_no >= 1", name="source_row_no_positive"),
        {"comment": "Public part of the dataset records, one row per accepted record."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Dataset item identifier."
    )
    dataset_import_batch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("dataset_import_batch.id", ondelete="RESTRICT"),
        comment="Import batch the record came from; never changes.",
    )
    source_row_no: Mapped[int] = mapped_column(
        Integer, comment="Position of the record in the source file; starts at 1."
    )
    public_payload: Mapped[dict[str, Any]] = mapped_column(
        JSON(none_as_null=True),
        comment="Values of the public columns only, as an object keyed by column name.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the item was written (UTC)."
    )
