"""ORM model of one accepted source file (``dataset_import_batch``)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CHAR,
    JSON,
    CheckConstraint,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.modules.dataset.value_sets import REVIEW_OUTCOMES

__all__ = ["DatasetImportBatch"]


class DatasetImportBatch(Base):
    """One source file of a dataset version, with its classification and its review.

    The row holds no answer, but ``missing_answer_count`` and ``missing_answer_rows`` tell
    which records are in the test set, so an ordinary query lists its columns and leaves them
    out, together with ``source_ref``, ``source_digest_salt``, the classification, the
    content digests and the review (Hard Rule 6). The JSON columns are ``json`` on
    PostgreSQL, not ``jsonb``: column names come from the source file, and ``jsonb`` refuses
    ``U+0000`` and lone surrogates. A NOT NULL one refuses Python ``None``.
    ``public_column_facts`` names public columns only and holds no value of them. Triggers refuse
    every change once the version is sealed, and a batch never moves to another version.
    """

    __tablename__ = "dataset_import_batch"
    __table_args__ = (
        UniqueConstraint(
            "dataset_version_id",
            "source_ordinal",
            name="uq_dataset_import_batch_version_id_source_ordinal",
        ),
        CheckConstraint("source_ordinal >= 1", name="source_ordinal_positive"),
        CheckConstraint("source_byte_size >= 0", name="source_byte_size_nonnegative"),
        CheckConstraint("item_count >= 0", name="item_count_nonnegative"),
        # Built from REVIEW_OUTCOMES; the text must stay equal to the migration's literal.
        CheckConstraint(
            "review_outcome IN (" + ", ".join(f"'{outcome}'" for outcome in REVIEW_OUTCOMES) + ")",
            name="review_outcome_allowed",
        ),
        CheckConstraint(
            "length(review_basis) >= 1 AND length(review_basis) <= 500",
            name="review_basis_length",
        ),
        CheckConstraint("missing_answer_count >= 0", name="missing_answer_count_nonnegative"),
        {"comment": "Accepted source files of a dataset version, one row per file."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Import batch identifier."
    )
    dataset_version_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("dataset_version.id", ondelete="RESTRICT"),
        comment="Dataset version the file belongs to; never changes.",
    )
    source_ordinal: Mapped[int] = mapped_column(
        Integer, comment="Position of the file within the version; starts at 1."
    )
    source_name: Mapped[str] = mapped_column(String, comment="Name of the source file.")
    source_byte_size: Mapped[int] = mapped_column(
        Integer, comment="Size of the source file in bytes."
    )
    source_digest: Mapped[str] = mapped_column(
        CHAR(64),
        comment="Keyed digest of the source file, taken at import; not a plain SHA-256.",
    )
    source_digest_salt: Mapped[str] = mapped_column(
        CHAR(64),
        comment="Random hex input of source_digest; never returned, logged or audited.",
    )
    source_ref: Mapped[str] = mapped_column(
        Text, comment="Restricted storage key of the source file; never shown to anyone."
    )
    record_path: Mapped[str] = mapped_column(
        String, comment="Where the records are in the file: $ or an RFC 6901 pointer."
    )
    preprocessing_version: Mapped[str] = mapped_column(
        String, comment="Version of the reading rules that produced the items."
    )
    item_count: Mapped[int] = mapped_column(
        Integer, comment="Records accepted from the file; 0 for a file without records."
    )
    classification_manifest: Mapped[dict[str, Any]] = mapped_column(
        JSON(none_as_null=True),
        comment="Which columns are public, answer, split or otherwise protected; no values.",
    )
    content_digests: Mapped[dict[str, Any]] = mapped_column(
        JSON(none_as_null=True),
        comment="Keyed digests of the public, protected and other content, checked on sealing.",
    )
    review_outcome: Mapped[str] = mapped_column(
        String(32), comment="Outcome of the personal data review of the file."
    )
    review_basis: Mapped[str] = mapped_column(
        String(500), comment="Reasons given for the review outcome; 1 to 500 characters."
    )
    review_evidence: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True),
        comment="Stored supporting document of the review; NULL when none was attached.",
    )
    reviewed_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that submitted the review; never changes.",
    )
    reviewed_at: Mapped[datetime] = mapped_column(
        UtcDateTime, comment="When the review was submitted (UTC)."
    )
    missing_answer_count: Mapped[int] = mapped_column(
        Integer, comment="Test records without an answer; restricted, it tells the test set."
    )
    missing_answer_rows: Mapped[list[int]] = mapped_column(
        JSON(none_as_null=True),
        comment="Row numbers of the first of those records; restricted, never listed.",
    )
    public_column_facts: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True),
        comment="Shape and completeness of each public column; NULL when never counted.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the file was imported (UTC)."
    )
