"""ORM model of the computed IAA of a dry-run round (``task_trial_iaa_result``)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CHAR, JSON, CheckConstraint, ForeignKey, Integer, String, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime

__all__ = ["TaskTrialIaaResult"]


class TaskTrialIaaResult(Base):
    """The complete IAA result of one dry-run round; at most one per round.

    The primary key is the round itself, so writing a result twice can only replace it, and
    deleting the round deletes its result. A row exists only for a round whose computation
    is done; the writer sets ``iaa_computation_status`` in the same transaction, which the
    database cannot check. The metrics live in ``result_payload`` (JSONB on PostgreSQL, JSON
    text on SQLite), one entry per output type, so a new task type needs no new column (Hard
    Rule 5); Python ``None`` is stored as SQL ``NULL`` and rejected by its NOT NULL. No
    column holds an answer, and no endpoint an annotator can reach may return the row (Hard
    Rule 6).
    """

    __tablename__ = "task_trial_iaa_result"
    __table_args__ = (
        CheckConstraint("result_schema_version >= 1", name="result_schema_version_positive"),
        {"comment": "Computed IAA of each finished dry-run round; at most one row per round."},
    )

    trial_round_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("task_trial_round.id", ondelete="CASCADE"),
        primary_key=True,
        comment="Dry-run round the result belongs to; one result per round.",
    )
    result_schema_version: Mapped[int] = mapped_column(
        Integer, comment="Format version of result_payload, so older results stay readable."
    )
    algorithm_version: Mapped[str] = mapped_column(
        String,
        comment="Identifiers of the algorithms used, comma-separated; 'none' if no output counted.",
    )
    input_digest: Mapped[str] = mapped_column(
        CHAR(64),
        comment="Hex SHA-256 of the annotation sources and exclusion rules; holds no answer.",
    )
    result_payload: Mapped[dict[str, Any]] = mapped_column(
        JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql"),
        comment="Metric or uncomputable reason per output type; an object, never JSON null.",
    )
    computed_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the computation finished (UTC)."
    )
