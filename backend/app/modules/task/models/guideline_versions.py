"""ORM model of an immutable task guideline version (``task_guideline_version``)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CHAR,
    JSON,
    CheckConstraint,
    ForeignKey,
    Integer,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime

__all__ = ["TaskGuidelineVersion"]

_EMPTY_LIST = text("'[]'")


class TaskGuidelineVersion(Base):
    """One complete guideline snapshot of a task; a row is never changed.

    Every task has version 1, written with the task even when both groups are empty, so a
    round can always pin a version. The annotator group and the reviewer group are kept in
    separate columns: the reviewer group may hold grading notes or sample answers, so a
    reader that serves annotators must only return the annotator group (Hard Rule 6).
    Attachment lists hold references into the shared upload storage, never file bytes.
    ``(task_id, id)`` is unique so ``task`` can point at a version of its own through a
    composite foreign key.
    """

    __tablename__ = "task_guideline_version"
    __table_args__ = (
        UniqueConstraint(
            "task_id", "version_no", name="uq_task_guideline_version_task_id_version_no"
        ),
        UniqueConstraint("task_id", "id", name="uq_task_guideline_version_task_id_id"),
        CheckConstraint("version_no >= 1", name="version_no_positive"),
        {"comment": "Immutable guideline snapshots of a task, one row per version."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Guideline version identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("task.id", ondelete="RESTRICT"),
        comment="Task this version belongs to.",
    )
    version_no: Mapped[int] = mapped_column(
        Integer,
        comment="Version number within the task; starts at 1 and goes up when content changes.",
    )
    annotator_guideline_text: Mapped[str] = mapped_column(
        Text,
        default="",
        server_default="",
        comment="Guideline text for annotators; an empty string means none.",
    )
    annotator_guideline_assets: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        default=list,
        server_default=_EMPTY_LIST,
        comment=(
            "Annotator attachments in upload order: object key, file name, media type "
            "and byte size of each."
        ),
    )
    reviewer_guideline_text: Mapped[str] = mapped_column(
        Text,
        default="",
        server_default="",
        comment="Guideline text for reviewers, kept apart from the annotator group.",
    )
    reviewer_guideline_assets: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        default=list,
        server_default=_EMPTY_LIST,
        comment=(
            "Reviewer attachments in upload order, kept apart from the annotator group; "
            "never served to annotators."
        ),
    )
    content_digest: Mapped[str] = mapped_column(
        CHAR(64),
        comment="Digest of the two texts and two attachment lists, to tell a real change.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the version was saved (UTC)."
    )
