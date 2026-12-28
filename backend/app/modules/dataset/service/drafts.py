"""Changing a draft: a successor version, more files, a stricter classification, discarding.

Neither creating a task nor replacing its files leaves a draft behind (``replacing``). Every change
of an existing draft first locks the version the way sealing does, so two of them never
overlap: the later one finds the version sealed or gone and is refused.

No step reads a protected value. Kept batches are copied inside the database, and a column
that stops being public is added to the protected values without reading those already there
(spec 05-03 §草稿階段修正分類只允許一個方向).
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field, replace

from pydantic import SecretStr
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.upload_storage import UploadStorage, UploadStorageError
from app.modules.dataset.digests import PartDigester, new_salt
from app.modules.dataset.errors import DatasetDraftError
from app.modules.dataset.json_object import read_object
from app.modules.dataset.manifest import StoredClassification, read_manifest, write_manifest
from app.modules.dataset.prepared_import import PreparedImport
from app.modules.dataset.repository import (
    DatasetDraftRepository,
    DatasetImportRepository,
    DatasetVersionRepository,
    FileReference,
    PublicContentRepository,
    PublicRow,
    PublicUpdate,
    SealingBatchRow,
    VersionRow,
)
from app.modules.dataset.repository.private_items import MovedValue, PrivateItemRepository
from app.modules.dataset.service.importing import (
    WRITE_BATCH_BYTES,
    WRITE_BATCH_ROWS,
    DatasetImportService,
    ImportContext,
)
from app.modules.dataset.stored_files import StoredFiles, review_scope, source_scope

__all__ = ["DatasetDraftService", "DiscardedFiles"]


@dataclass(frozen=True)
class DiscardedFiles:
    """The stored files nothing refers to once a version or its content is really gone.

    Attributes:
        dataset_id: The dataset they belonged to.
        sources: Their source files.
        documents: Their supporting documents.
    """

    dataset_id: uuid.UUID
    sources: tuple[str, ...] = field(repr=False)
    documents: tuple[str, ...] = field(repr=False)

    @classmethod
    def unshared(
        cls, dataset_id: uuid.UUID, own: Sequence[FileReference], others: Sequence[FileReference]
    ) -> "DiscardedFiles":
        """Return the files of one version that no other version of the dataset uses.

        Args:
            dataset_id: The dataset.
            own: What the version refers to.
            others: What all the others refer to, drafts included.
        """
        sources = {reference.source_ref for reference in others}
        documents = {reference.evidence_ref for reference in others}
        return cls(
            dataset_id,
            tuple(r.source_ref for r in own if r.source_ref not in sources),
            tuple(
                r.evidence_ref
                for r in own
                if r.evidence_ref is not None and r.evidence_ref not in documents
            ),
        )

    @property
    def count(self) -> int:
        """How many files they are."""
        return len(self.sources) + len(self.documents)

    def delete(self, storage: UploadStorage) -> None:
        """Delete the files, trying all of them; blocks, and may be repeated.

        A discarded draft deletes them after its commit. A version that loses its content does
        it before, when the database has agreed already, so that its record is never wrong. A
        file that is gone counts as deleted.

        Raises:
            UploadStorageError: Some files are still there.
        """
        failed = False
        for scope, keys in (
            (source_scope(self.dataset_id), self.sources),
            (review_scope(self.dataset_id), self.documents),
        ):
            for key in keys:
                try:
                    storage.delete(scope, key)
                except UploadStorageError:
                    failed = True
        if failed:
            raise UploadStorageError("delete_failed")


def _split_public(
    rows: Sequence[PublicRow], column: str
) -> list[tuple[PublicRow, str, str | None]]:
    """Return each row with its public text without ``column``, and the column's own text."""
    result: list[tuple[PublicRow, str, str | None]] = []
    for row in rows:
        (names, _, members), _ = read_object(row.payload, 0)
        kept = [text for name, text in zip(names, members, strict=True) if name != column]
        moved = next(
            (text for name, text in zip(names, members, strict=True) if name == column), None
        )
        result.append((row, "{" + ",".join(kept) + "}", moved))
    return result


class DatasetDraftService:
    """Opens, changes and discards drafts in the caller's transaction; never commits.

    Args:
        imports: Writes the new files of a draft.
        digest_key: The platform's digest key.
        page_rows: The most items read or written at a time while a column moves.
    """

    def __init__(
        self,
        imports: DatasetImportService,
        digest_key: SecretStr,
        *,
        page_rows: int = WRITE_BATCH_ROWS,
    ) -> None:
        self._imports = imports
        self._key = digest_key
        self._page_rows = page_rows

    async def open_successor(
        self,
        db: AsyncSession,
        base_version_id: uuid.UUID,
        kept_ordinals: Sequence[int],
        prepared: PreparedImport | None,
        stored: StoredFiles | None,
        context: ImportContext,
    ) -> uuid.UUID:
        """Open the next version of a dataset as a draft with its own complete rows.

        Args:
            db: The caller's session.
            base_version_id: The sealed version it comes from; it does not change.
            kept_ordinals: The source orders of the base to copy, in the order they get.
            prepared: New files that follow the kept ones, or ``None``.
            stored: The stored new files; given exactly when ``prepared`` is.
            context: Who does it, for which task and when.

        Returns:
            The draft, to be sealed by the caller.

        Raises:
            DatasetDraftError: ``not_sealed``, ``draft_exists`` or ``unknown_source``.
            sqlalchemy.exc.SQLAlchemyError: Writing failed; the caller rolls back.
        """
        drafts, versions = DatasetDraftRepository(db), DatasetVersionRepository(db)
        base = await versions.find(base_version_id)
        if base is None or base.state != "sealed":
            raise DatasetDraftError("not_sealed")
        await drafts.lock_dataset(base.dataset_id)
        newest, has_draft = await drafts.newest(base.dataset_id)
        if has_draft:
            raise DatasetDraftError("draft_exists")
        available = await drafts.batch_ids(base_version_id)
        if len(set(kept_ordinals)) != len(kept_ordinals) or not available.keys() >= set(
            kept_ordinals
        ):
            raise DatasetDraftError("unknown_source")
        version_id = uuid.uuid4()
        await DatasetImportRepository(db).add_draft(
            version_id,
            base.dataset_id,
            newest + 1,
            new_salt(),
            context.now,
            context.account_id,
            base_version_id,
        )
        private = PrivateItemRepository(db)
        for ordinal, kept in enumerate(kept_ordinals, start=1):
            source, target = available[kept], uuid.uuid4()
            await drafts.copy_batch(source, target, version_id, ordinal, context.now)
            await private.copy_batch(source, target, context.now)
        if prepared is not None and stored is not None:
            await self._imports.add_files(
                db, version_id, len(kept_ordinals) + 1, prepared, stored, context
            )
        return version_id

    async def add_files(
        self,
        db: AsyncSession,
        version_id: uuid.UUID,
        prepared: PreparedImport,
        stored: StoredFiles,
        context: ImportContext,
    ) -> None:
        """Add new files to a draft, after its existing ones.

        Args:
            db: The caller's session.
            version_id: The draft.
            prepared: The import that passed.
            stored: Its files.
            context: Who does it, for which task and when.

        Raises:
            DatasetDraftError: ``not_a_draft``.
            sqlalchemy.exc.SQLAlchemyError: Writing failed; the caller rolls back.
        """
        await self._lock(db, version_id)
        ordinals = await DatasetDraftRepository(db).batch_ids(version_id)
        first = max(ordinals, default=0) + 1
        await self._imports.add_files(db, version_id, first, prepared, stored, context)

    async def protect_column(
        self, db: AsyncSession, version_id: uuid.UUID, ordinal: int, column: str
    ) -> None:
        """Turn a public column of one source file into other protected data.

        This is the only direction a draft allows: it needs nothing that was protected. The
        digest of the public part is taken again and the moved column gets its own, so the
        version still covers every value.

        Args:
            db: The caller's session.
            version_id: The draft.
            ordinal: The source order of the file.
            column: The column.

        Raises:
            DatasetDraftError: ``not_a_draft``, ``unknown_source``, or ``reupload_required``
                for a column that is not public, unclassified ones included.
            sqlalchemy.exc.SQLAlchemyError: Writing failed; the caller rolls back.
        """
        await self._lock(db, version_id)
        batches = await DatasetVersionRepository(db).sealing_batches(version_id)
        batch = next((b for b in batches if b.source_ordinal == ordinal), None)
        if batch is None:
            raise DatasetDraftError("unknown_source")
        stored = read_manifest(batch.classification_manifest)
        if stored is None or column not in stored.columns.public:
            raise DatasetDraftError("reupload_required")
        public, moved = await self._move(db, batch, column)
        columns = replace(
            stored.columns,
            public=tuple(name for name in stored.columns.public if name != column),
            other=(*stored.columns.other, column),
        )
        manifest = StoredClassification(columns, (*stored.moved_to_other, column))
        digests = {
            **batch.content_digests,
            "public": public,
            "moved": {**batch.content_digests.get("moved", {}), column: moved},
        }
        facts = batch.public_column_facts
        if facts is not None:
            facts = {name: each for name, each in facts.items() if name != column}
        await DatasetDraftRepository(db).set_classification(
            batch.batch_id, write_manifest(manifest), digests, facts
        )

    async def _move(self, db: AsyncSession, batch: SealingBatchRow, column: str) -> tuple[str, str]:
        """Move the values of ``column``; return the new public digest and the column's own."""
        drafts, private = DatasetDraftRepository(db), PrivateItemRepository(db)
        public, moved = PartDigester(self._key, "public"), PartDigester(self._key, "moved")
        contents = PublicContentRepository(db)
        async for page in contents.public_pages(batch.batch_id, self._page_rows, WRITE_BATCH_BYTES):
            updates: list[PublicUpdate] = []
            values: list[MovedValue] = []
            for row, text, member in _split_public(page, column):
                public.add(row.row_no, text)
                moved.add(row.row_no, member)
                if member is not None:
                    updates.append({"item_id": row.item_id, "payload": text})
                    values.append({"item_id": row.item_id, "member": member})
            if updates:
                await drafts.set_public(updates)
                await private.add_moved(values)
        return public.digest(), moved.digest()

    async def discard(self, db: AsyncSession, version_id: uuid.UUID) -> DiscardedFiles:
        """Delete a draft that was never sealed, with everything only it holds.

        The dataset goes as well when this was its only version. Commits nothing and deletes
        no file: the caller deletes the returned ones after its commit.

        Args:
            db: The caller's session.
            version_id: The draft.

        Returns:
            The files no other version of the dataset refers to.

        Raises:
            DatasetDraftError: ``not_a_draft``, or ``in_use`` when a round refers to one of
                its items.
            sqlalchemy.exc.SQLAlchemyError: Deleting failed; the caller rolls back.
        """
        version = await self._lock(db, version_id)
        drafts = DatasetDraftRepository(db)
        own = await drafts.file_references(version.dataset_id, version_id, inside=True)
        others = await drafts.file_references(version.dataset_id, version_id, inside=False)
        try:
            await PrivateItemRepository(db).delete_all(version_id)
            await drafts.delete_public(version_id)
            await drafts.delete_version(version_id, version.dataset_id)
        except IntegrityError:
            in_use = True
        else:
            in_use = False
        if in_use:
            raise DatasetDraftError("in_use")
        return DiscardedFiles.unshared(version.dataset_id, own, others)

    @staticmethod
    async def _lock(db: AsyncSession, version_id: uuid.UUID) -> VersionRow:
        versions = DatasetVersionRepository(db)
        version = await versions.find(version_id) if await versions.lock_draft(version_id) else None
        if version is None:
            raise DatasetDraftError("not_a_draft")
        return version
