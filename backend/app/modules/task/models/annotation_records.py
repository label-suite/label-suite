"""ORM model of an annotator's draft or submitted answer (``annotation_record``)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UtcDateTime
from app.modules.task.work_states import ANNOTATION_RECORD_STATUSES

__all__ = ["AnnotationRecord"]

_NOT_ABANDONED = "status <> 'abandoned'"


class AnnotationRecord(Base):
    """One annotator's answer for one slot: a saved draft, a submission or an abandoned draft.

    A slot has at most one record that is not abandoned (the partial unique index
    ``ix_annotation_record_run_assignment_not_abandoned``), so a successor adds a record of
    their own after the predecessor's draft is abandoned. An abandoned record keeps its
    original author and is never deleted. The answer lives in ``answer_payload`` (JSONB on
    PostgreSQL, JSON text on SQLite), so a new task type needs no new column (Hard Rule 5);
    Python ``None`` is stored as SQL ``NULL`` and rejected by its NOT NULL. "Not started" is
    derived from there being no live record and is never stored.

    PostgreSQL counts the table again after a hundredth of it has changed (revision
    ``b7d2c9e4f135``); that setting is not declared here, because Alembic does not compare it.
    """

    __tablename__ = "annotation_record"
    __table_args__ = (
        Index(
            "ix_annotation_record_run_assignment_not_abandoned",
            "run_id",
            "assignment_id",
            unique=True,
            postgresql_where=text(_NOT_ABANDONED),
            sqlite_where=text(_NOT_ABANDONED),
        ),
        Index(
            "ix_annotation_record_task_id_author_status",
            "task_id",
            "author_membership_id",
            "status",
        ),
        ForeignKeyConstraint(
            ["task_id", "run_id", "assignment_id"],
            [
                "task_annotation_assignment.task_id",
                "task_annotation_assignment.task_run_id",
                "task_annotation_assignment.id",
            ],
            name="fk_annotation_record_assignment",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["task_id", "author_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_annotation_record_author_membership",
            ondelete="RESTRICT",
        ),
        CheckConstraint("version >= 1", name="version_positive"),
        # Built from ANNOTATION_RECORD_STATUSES; the text must stay equal to the migration's.
        CheckConstraint(
            "status IN (" + ", ".join(f"'{status}'" for status in ANNOTATION_RECORD_STATUSES) + ")",
            name="status_allowed",
        ),
        CheckConstraint(
            "status <> 'submitted' OR submitted_at IS NOT NULL", name="submitted_has_time"
        ),
        CheckConstraint(
            "status <> 'abandoned' OR abandoned_at IS NOT NULL", name="abandoned_has_time"
        ),
        {"comment": "Annotators' drafts and submissions per slot; at most one live per slot."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Annotation record identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Task of the slot; first part of the review unit key."
    )
    run_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Run of the slot; second part of the review unit key."
    )
    assignment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Annotation slot the record answers; third part of the review unit key."
    )
    author_membership_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        comment="Annotator membership that wrote the record; kept when the draft is abandoned.",
    )
    answer_payload: Mapped[dict[str, Any]] = mapped_column(
        JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql"),
        comment="The answer, one entry per output type; an object, never JSON null.",
    )
    note: Mapped[str | None] = mapped_column(
        Text, comment="The assignee's note; stored but not shown by any screen."
    )
    version: Mapped[int] = mapped_column(
        Integer, comment="Optimistic lock version; starts at 1 and grows with each save."
    )
    status: Mapped[str] = mapped_column(
        String(16), comment="Record status: saved, submitted or abandoned."
    )
    saved_at: Mapped[datetime] = mapped_column(
        UtcDateTime, comment="When the record was last saved (UTC)."
    )
    submitted_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the record was submitted (UTC); NULL until then."
    )
    abandoned_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the draft was abandoned (UTC); NULL unless abandoned."
    )
