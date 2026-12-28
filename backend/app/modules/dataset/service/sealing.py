"""Sealing a draft: the only step that makes a version usable, and the last one that writes it.

Creating a task seals in the same transaction as the import, and replacing the files of a
draft task will seal the successor version the same way. Nothing here reads a protected value
or opens a source file (spec 05-03 §定版): the digests taken at the import stand for them.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.modules.dataset.classification import FileReview, check_review
from app.modules.dataset.digests import BatchFacts, columns_digest, version_digest
from app.modules.dataset.errors import DatasetNotSealableError, NotSealableReason
from app.modules.dataset.manifest import StoredClassification, read_manifest
from app.modules.dataset.repository import (
    DatasetVersionRepository,
    SealingBatchRow,
    VersionRow,
)
from app.modules.dataset.repository.private_items import PrivateItemRepository
from app.modules.dataset.value_sets import REVIEW_OUTCOMES

__all__ = ["DatasetSealingService", "SealContext", "SealedVersion"]

_DIGEST_LENGTH = 64
_DIGEST_NAMES = frozenset({"public", "protected", "other", "columns"})


@dataclass(frozen=True)
class SealContext:
    """Who seals, for which task and when.

    Attributes:
        actor: For the audit log.
        task_id: The task the dataset is for.
        now: The one time of the whole operation.
    """

    actor: AuditActor
    task_id: uuid.UUID
    now: datetime


@dataclass(frozen=True)
class SealedVersion:
    """A sealed version; nothing in it is protected.

    Attributes:
        version_id: The version.
        version_no: Its number within the dataset.
        content_digest: Its keyed digest.
        sealed_at: When it was sealed.
        item_count: How many records it holds.
        already_sealed: It was sealed before this call, which then wrote nothing.
    """

    version_id: uuid.UUID
    version_no: int
    content_digest: str
    sealed_at: datetime
    item_count: int
    already_sealed: bool


def _is_digest(value: object) -> bool:
    return (
        isinstance(value, str)
        and len(value) == _DIGEST_LENGTH
        and set(value) <= set("0123456789abcdef")
    )


def _digests_complete(digests: Mapping[str, Any], stored: StoredClassification) -> bool:
    expected = _DIGEST_NAMES | ({"moved"} if stored.moved_to_other else set())
    moved = digests.get("moved", {})
    return (
        set(digests) == expected
        and all(_is_digest(digests[name]) for name in _DIGEST_NAMES)
        and set(moved) == set(stored.moved_to_other)
        and all(_is_digest(value) for value in moved.values())
    )


class DatasetSealingService:
    """Seals drafts in the caller's transaction; stateless apart from the digest key.

    Args:
        digest_key: The platform's digest key.
    """

    def __init__(self, digest_key: SecretStr) -> None:
        self._key = digest_key

    async def seal(
        self, db: AsyncSession, version_id: uuid.UUID, context: SealContext
    ) -> SealedVersion:
        """Check a draft, then write its digest, time and state and one audit record.

        Sealing twice is safe: the second call, also one that waited for the first, returns
        the first result and writes nothing. Commits nothing.

        Args:
            db: The caller's session.
            version_id: The version to seal.
            context: Who seals, for which task and when.

        Returns:
            The sealed version.

        Raises:
            DatasetNotSealableError: The draft is not complete. The caller rolls back and the
                version stays a draft.
            LookupError: There is no such version, a bug in the caller.
            sqlalchemy.exc.SQLAlchemyError: Writing failed; the caller rolls back.
        """
        versions = DatasetVersionRepository(db)
        is_draft = await versions.lock_draft(version_id)
        version = await versions.find(version_id)
        if version is None:
            raise LookupError("unknown_dataset_version")
        if not is_draft:
            return await self._sealed_before(versions, version)
        batches = await versions.sealing_batches(version_id)
        reason = self._incomplete(
            batches,
            await versions.item_counts(version_id),
            await PrivateItemRepository(db).counts(version_id),
        )
        if reason is not None:
            raise DatasetNotSealableError(reason)
        assert version.digest_salt is not None, "a draft always has a salt"  # noqa: S101
        digest = version_digest(self._key, version.digest_salt, [_facts(b) for b in batches])
        await versions.seal(version_id, digest, context.now)
        item_count = sum(batch.item_count for batch in batches)
        self._record(db, version, len(batches), item_count, context)
        await db.flush()
        return SealedVersion(
            version_id, version.version_no, digest, context.now, item_count, already_sealed=False
        )

    @staticmethod
    async def _sealed_before(
        versions: DatasetVersionRepository, version: VersionRow
    ) -> SealedVersion:
        if version.content_digest is None or version.sealed_at is None:
            raise LookupError("dataset_version_not_sealed")
        return SealedVersion(
            version.version_id,
            version.version_no,
            version.content_digest,
            version.sealed_at,
            await versions.item_count(version.version_id),
            already_sealed=True,
        )

    def _incomplete(
        self,
        batches: Sequence[SealingBatchRow],
        items: Mapping[uuid.UUID, int],
        private: Mapping[uuid.UUID, int],
    ) -> NotSealableReason | None:
        """Return the first reason a draft cannot be sealed, or ``None``."""
        ordinals = [batch.source_ordinal for batch in batches]
        if not batches or ordinals != list(range(1, len(batches) + 1)):
            return "source_order"
        for batch in batches:
            if reason := self._incomplete_batch(batch):
                return reason
            if items.get(batch.batch_id, 0) != batch.item_count:
                return "item_count"
            if private.get(batch.batch_id, 0) != batch.item_count:
                return "private_count"
        return None

    def _incomplete_batch(self, batch: SealingBatchRow) -> NotSealableReason | None:
        stored = read_manifest(batch.classification_manifest)
        if stored is None:
            return "classification"
        digests = batch.content_digests
        if not _is_digest(batch.source_digest) or not _digests_complete(digests, stored):
            return "digests"
        # The digest of all the names was taken from the file, so a column that went missing
        # from the classification shows without a look at the protected rows.
        if digests["columns"] != columns_digest(stored.columns.names()):
            return "classification"
        # A file from before the facts were counted has none, and one without records no column.
        facts = batch.public_column_facts
        if facts is not None and batch.item_count and set(facts) != set(stored.columns.public):
            return "classification"
        if batch.review_outcome not in REVIEW_OUTCOMES:
            return "review"
        review = FileReview(batch.review_outcome, batch.review_basis)
        if check_review(review, stored.columns, file_no=0):
            return "review"
        return None

    @staticmethod
    def _record(
        db: AsyncSession,
        version: VersionRow,
        batch_count: int,
        item_count: int,
        context: SealContext,
    ) -> None:
        AuditRecorder(clock=lambda: context.now).record(
            db,
            AuditEntry(
                action="dataset_version.sealed",
                target_type="dataset_version",
                target_id=str(version.version_id),
                actor=context.actor,
                task_id=context.task_id,
                details={
                    "version_no": version.version_no,
                    "batch_count": batch_count,
                    "item_count": item_count,
                },
            ),
        )


def _facts(batch: SealingBatchRow) -> BatchFacts:
    return BatchFacts(
        source_ordinal=batch.source_ordinal,
        source_digest=batch.source_digest,
        record_path=batch.record_path,
        preprocessing_version=batch.preprocessing_version,
        item_count=batch.item_count,
        classification_manifest=batch.classification_manifest,
        content_digests=batch.content_digests,
    )
