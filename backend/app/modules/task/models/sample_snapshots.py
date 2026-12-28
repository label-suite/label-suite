"""ORM model of the immutable selection record of one publication (``task_sample_snapshot``)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CHAR, JSON, CheckConstraint, ForeignKey, Integer, String, Text, Uuid, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.modules.task.models.tasks import MIN_ANNOTATORS_FLOOR

__all__ = ["TaskSampleSnapshot"]


class TaskSampleSnapshot(Base):
    """The selection record of one publication: seed, thresholds and a digest of the items.

    A row is never changed. It holds only a digest and a private reference to the ordered
    list of public item ids, never the items or any answer; the items a run really holds are
    its ``task_run_item`` rows. ``target_agreement_overrides`` stores Python ``None`` as SQL
    ``NULL``, so its NOT NULL rejects it. That a dry run has a requested sampling value and
    the official run has none is checked by the application: the stage is on ``task_run``.
    """

    __tablename__ = "task_sample_snapshot"
    __table_args__ = (
        CheckConstraint(
            "requested_sampling_value IS NULL OR requested_sampling_value >= 1",
            name="requested_sampling_value_positive",
        ),
        CheckConstraint(f"min_annotators >= {MIN_ANNOTATORS_FLOOR}", name="min_annotators_minimum"),
        {"comment": "Immutable selection records of publications; no item content or answer."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Selection snapshot identifier."
    )
    task_run_cycle_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "task_run_cycle.id",
            ondelete="RESTRICT",
            name="fk_task_sample_snapshot_task_run_cycle_id_task_run_cycle",
        ),
        comment="Publication cycle the snapshot was taken in.",
    )
    selection_seed: Mapped[str] = mapped_column(
        String, comment="Random seed this selection actually used."
    )
    selection_algorithm_version: Mapped[str] = mapped_column(
        String, comment="Selection algorithm version this selection actually used."
    )
    requested_sampling_value: Mapped[int | None] = mapped_column(
        Integer, comment="Number of items a dry run asked for; NULL for the official run."
    )
    target_agreement_overrides: Mapped[dict[str, Any]] = mapped_column(
        JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql"),
        default=dict,
        server_default=text("'{}'"),
        comment="Agreement thresholds frozen at publication; an object, never JSON null.",
    )
    min_annotators: Mapped[int] = mapped_column(
        Integer, comment="Fewest annotators per item, frozen at publication; at least 1."
    )
    selection_manifest_ref: Mapped[str] = mapped_column(
        Text,
        comment="Private, content-addressed location of the ordered public item id list.",
    )
    selected_item_digest: Mapped[str] = mapped_column(
        CHAR(64), comment="Hex SHA-256 of the ordered public item id list."
    )
    locked_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the selection was locked (UTC)."
    )
    locked_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "users.id",
            ondelete="RESTRICT",
            name="fk_task_sample_snapshot_locked_by_user_id_users",
        ),
        comment="Account that published and locked the selection.",
    )
