"""ORM model of a complete dataset snapshot (``dataset_version``)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    CHAR,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.modules.dataset.value_sets import DATASET_VERSION_STATES

__all__ = ["DatasetVersion"]

_DRAFT = "state = 'draft'"


class DatasetVersion(Base):
    """One complete snapshot of a dataset, a draft until it is sealed.

    A dataset has at most one draft (the partial unique index
    ``ix_dataset_version_dataset_id_draft``). Sealing writes ``state``, ``content_digest``
    and ``sealed_at`` together. After that, database triggers refuse every change to the
    version and to its batches, items and private rows, and they refuse to insert a version
    that is already sealed. ``id`` and ``dataset_id`` never change, not even in a draft.
    ``parent_version_id`` only records where a version came from; the composite foreign key
    keeps the parent in the same dataset. ``digest_salt`` never leaves the database: with it,
    the digest could be used to try out guessed answers.
    """

    __tablename__ = "dataset_version"
    __table_args__ = (
        UniqueConstraint(
            "dataset_id", "version_no", name="uq_dataset_version_dataset_id_version_no"
        ),
        UniqueConstraint("dataset_id", "id", name="uq_dataset_version_dataset_id_id"),
        Index(
            "ix_dataset_version_dataset_id_draft",
            "dataset_id",
            unique=True,
            postgresql_where=text(_DRAFT),
            sqlite_where=text(_DRAFT),
        ),
        ForeignKeyConstraint(
            ["dataset_id", "parent_version_id"],
            ["dataset_version.dataset_id", "dataset_version.id"],
            name="fk_dataset_version_parent_version",
            ondelete="RESTRICT",
        ),
        CheckConstraint("version_no >= 1", name="version_no_positive"),
        CheckConstraint("parent_version_id <> id", name="parent_not_self"),
        # Built from DATASET_VERSION_STATES; the text must stay equal to the migration's literal.
        CheckConstraint(
            "state IN (" + ", ".join(f"'{state}'" for state in DATASET_VERSION_STATES) + ")",
            name="state_allowed",
        ),
        CheckConstraint(
            "(state = 'draft' AND content_digest IS NULL AND sealed_at IS NULL)"
            " OR (state = 'sealed' AND content_digest IS NOT NULL AND sealed_at IS NOT NULL)",
            name="sealed_fields_together",
        ),
        {"comment": "Complete dataset snapshots; a sealed one can never change again."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Dataset version identifier."
    )
    dataset_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("dataset.id", ondelete="RESTRICT"),
        comment="Dataset the version belongs to; never changes.",
    )
    version_no: Mapped[int] = mapped_column(
        Integer, comment="Version number within the dataset; starts at 1 and only goes up."
    )
    parent_version_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        comment="Version this one was made from, in the same dataset; NULL for the first.",
    )
    state: Mapped[str] = mapped_column(
        String(16), comment="draft or sealed; a sealed version never goes back to draft."
    )
    content_digest: Mapped[str | None] = mapped_column(
        CHAR(64),
        comment="Keyed digest of the whole snapshot; set when sealing, NULL in a draft.",
    )
    digest_salt: Mapped[str] = mapped_column(
        CHAR(64),
        comment="Random hex input of content_digest; never returned, logged or audited.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the version was created (UTC)."
    )
    sealed_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the version was sealed (UTC); NULL in a draft."
    )
