"""ORM model of the prepared text a dataset item is found by (``task_item_search_text``)."""

import uuid

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base

__all__ = ["TaskItemSearchText"]


class TaskItemSearchText(Base):
    """What the search of a list compares for one item under one configuration version.

    A value derived by ``item_summary.search_entry``. A configuration version never changes, so
    neither does its row. It has the ``id`` when the list shows it, the inputs and the chosen
    title, and never a word of any other column (Hard Rule 6); no response gives it out, and
    ``repr`` of a row does not show it. ``named_by_id`` is the answer for the whole dataset version
    kept beside each item, so that a list never has to look at the records of others for it.

    The key starts with the item: a dataset's items are deleted one by one, and the foreign key
    looks for each of them here. The index on the version answers which items have a
    text without reading any.
    """

    __tablename__ = "task_item_search_text"
    __table_args__ = (
        CheckConstraint(
            "(summary_count IS NULL AND summary_count_kind IS NULL) OR (summary_count IS NOT NULL "
            "AND summary_count_kind IS NOT NULL AND summary_count_kind IN ('items', 'fields'))",
            name="summary_count_pair",
        ),
        Index(
            "ix_task_item_search_text_config_version_id_dataset_item_id",
            "config_version_id",
            "dataset_item_id",
        ),
        {"comment": "Prepared search text of dataset items; one row per version and item."},
    )

    dataset_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "dataset_item.id",
            ondelete="CASCADE",
            name="fk_task_item_search_text_dataset_item_id_dataset_item",
            use_alter=True,
        ),
        primary_key=True,
        comment="Public dataset item the text belongs to.",
    )
    config_version_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("task_config_version.id", ondelete="CASCADE"),
        primary_key=True,
        comment="Configuration version whose rules made the text.",
    )
    search_text: Mapped[str] = mapped_column(
        Text, comment="Searchable texts, A to Z in lower case, separated by U+001E."
    )
    named_by_id: Mapped[bool] = mapped_column(
        Boolean,
        comment="Whether lists show the items by their id; the same for the whole version.",
    )
    summary_count: Mapped[int | None] = mapped_column(
        Integer, comment="Number in the summary when it is a count; NULL when it is a text."
    )
    summary_count_kind: Mapped[str | None] = mapped_column(
        String(16), comment="What the number counts: items or fields; NULL without a number."
    )
