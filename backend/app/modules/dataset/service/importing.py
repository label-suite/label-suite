"""Taking in a dataset: read and check, store the files, write the rows (dataset-import D2).

The three steps are separate because only the last one belongs to the caller's transaction:
``check`` and ``prepare`` finish before it opens, so a refused file never reaches the database
and the write lock of the Lite tier is held for the writing alone. ``write`` never commits.

The import knows columns, never a task type or an output type (Hard Rule 5), and it logs
nothing: every failure is a code or an exception without content (Hard Rule 6).
"""

import uuid
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import datetime
from functools import partial

from anyio import CapacityLimiter, to_thread
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor
from app.core.upload_storage import StoredUpload, UploadPolicy, UploadStorage
from app.modules.dataset.classification import (
    REVIEW_BASIS_MAX_LENGTH,
    DatasetProblem,
    FileReview,
    ItemParts,
)
from app.modules.dataset.column_facts import stored_facts
from app.modules.dataset.digests import new_salt, request_digest, source_digest
from app.modules.dataset.import_plan import ImportPlan, UploadedFile, check_plan
from app.modules.dataset.manifest import StoredClassification, write_manifest
from app.modules.dataset.prepared_import import (
    PreparedFile,
    PreparedImport,
    ordered_problems,
    prepare_import,
)
from app.modules.dataset.reading_rules import JS_WHITESPACE, PREPROCESSING_VERSION
from app.modules.dataset.repository import DatasetImportRepository
from app.modules.dataset.repository.private_items import PrivateItemRepository
from app.modules.dataset.service.sealing import (
    DatasetSealingService,
    SealContext,
    SealedVersion,
)
from app.modules.dataset.stored_files import StoredFiles, store_files

__all__ = [
    "MAX_CONCURRENT_READS",
    "WRITE_BATCH_BYTES",
    "WRITE_BATCH_ROWS",
    "DatasetImportService",
    "ImportContext",
]

MAX_CONCURRENT_READS = 2
"""How many imports read files at the same time; the next one waits. Reading is pure CPU."""
WRITE_BATCH_ROWS = 5_000
"""The most records one statement writes."""
WRITE_BATCH_BYTES = 8 * 1024 * 1024
"""The most text one statement writes, unless one record alone holds more."""


@dataclass(frozen=True)
class ImportContext:
    """Who imports, for which task and when.

    Attributes:
        account_id: The creator, who submitted the reviews.
        actor: The same person for the audit log.
        task_id: The task the dataset is for.
        now: The one time of the whole operation.
    """

    account_id: uuid.UUID
    actor: AuditActor
    task_id: uuid.UUID
    now: datetime

    def for_sealing(self) -> SealContext:
        """Return the same operation as sealing takes it."""
        return SealContext(self.actor, self.task_id, self.now)


def _stored_basis(review: FileReview) -> str:
    """Return the reasons as sent, without the white space around them if they fit only so."""
    basis = review.basis
    return basis if len(basis) <= REVIEW_BASIS_MAX_LENGTH else basis.strip(JS_WHITESPACE)


def _document(stored: StoredUpload) -> dict[str, object]:
    return {
        "object_key": stored.object_key,
        "filename": stored.filename,
        "media_type": stored.media_type,
        "byte_size": stored.byte_size,
    }


class DatasetImportService:
    """Reads, stores and writes datasets; keep one per process, for its limiter.

    Args:
        storage: The private upload storage.
        digest_key: The platform's digest key.
        evidence_policy: What a review's supporting document may be.
        batch_rows: The most records one statement writes.
    """

    def __init__(
        self,
        storage: UploadStorage,
        digest_key: SecretStr,
        evidence_policy: UploadPolicy,
        *,
        batch_rows: int = WRITE_BATCH_ROWS,
    ) -> None:
        self._storage = storage
        self._key = digest_key
        self._evidence_policy = evidence_policy
        self._batch_rows = batch_rows
        self._sealing = DatasetSealingService(digest_key)
        self._readers = CapacityLimiter(MAX_CONCURRENT_READS)

    def check(
        self, files: Sequence[UploadedFile], evidence: Sequence[UploadedFile], plan: ImportPlan
    ) -> list[DatasetProblem]:
        """Return the problems that need no file content, in reporting order."""
        return ordered_problems(check_plan(files, len(evidence), plan))

    def request_digest(self, account_id: uuid.UUID, request_key: str, content: object) -> str:
        """Return the keyed digest that recognises a repeated request with a dataset.

        ``content`` holds the plain SHA-256 of every source file, so an unkeyed digest of it
        would let whoever sees the database try out answers.

        Args:
            account_id: The account that sent the request.
            request_key: Its ``Idempotency-Key``.
            content: The request as JSON-compatible data.
        """
        return request_digest(self._key, account_id, request_key, content)

    async def prepare(self, files: Sequence[UploadedFile], plan: ImportPlan) -> PreparedImport:
        """Read and check every file; at most ``MAX_CONCURRENT_READS`` imports at a time.

        Args:
            files: The source files, one per ``plan.files``, that passed ``check``.
            plan: The declarations.

        Returns:
            The import, with the platform's own record count; the caller closes it.

        Raises:
            DatasetImportRefusedError: Something breaks a rule; nothing is kept.
            OSError: Reading failed or the temporary directory is full; nothing is kept.
        """
        return await to_thread.run_sync(
            prepare_import, files, plan, self._key, limiter=self._readers
        )

    async def store(
        self, prepared: PreparedImport, evidence: Sequence[UploadedFile], dataset_id: uuid.UUID
    ) -> StoredFiles:
        """Copy the files into the private storage, before the transaction starts.

        Args:
            prepared: The import that passed.
            evidence: The supporting documents its plan names by position.
            dataset_id: The dataset they will belong to.

        Returns:
            The published files. The caller retains them after its commit, or discards them
            once it is certain that nothing was committed.

        Raises:
            DatasetImportRefusedError: A supporting document is not what it says; nothing is
                kept.
            UploadStorageError: The storage failed.
        """
        sources = [file.upload for file in prepared.files]
        return await to_thread.run_sync(
            partial(
                store_files, self._storage, dataset_id, sources, evidence, self._evidence_policy
            )
        )

    async def write(
        self,
        db: AsyncSession,
        prepared: PreparedImport,
        stored: StoredFiles,
        dataset_id: uuid.UUID,
        context: ImportContext,
    ) -> SealedVersion:
        """Write a new dataset and seal its first version; commits nothing.

        Args:
            db: The caller's session, in the transaction that creates the task.
            prepared: The import that passed.
            stored: Its files.
            dataset_id: The identifier ``store`` was given.
            context: Who imports, for which task and when.

        Returns:
            The sealed version, ready to be bound to the task.

        Raises:
            DatasetNotSealableError: The written rows do not add up; the caller rolls back.
            sqlalchemy.exc.SQLAlchemyError: Writing failed; the caller rolls back.
        """
        version_id = await self.write_draft(db, prepared, stored, dataset_id, context)
        return await self._sealing.seal(db, version_id, context.for_sealing())

    async def write_draft(
        self,
        db: AsyncSession,
        prepared: PreparedImport,
        stored: StoredFiles,
        dataset_id: uuid.UUID,
        context: ImportContext,
    ) -> uuid.UUID:
        """Write a new dataset with its first version, a draft; commits nothing.

        Args:
            db: The caller's session, in the transaction that creates the task.
            prepared: The import that passed.
            stored: Its files.
            dataset_id: The identifier ``store`` was given.
            context: Who imports, for which task and when.

        Returns:
            The draft version.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: Writing failed; the caller rolls back.
        """
        imports = DatasetImportRepository(db)
        version_id = uuid.uuid4()
        await imports.add_dataset(dataset_id, context.account_id, context.now)
        await imports.add_draft(
            version_id, dataset_id, 1, new_salt(), context.now, context.account_id
        )
        await self.add_files(db, version_id, 1, prepared, stored, context)
        return version_id

    async def add_files(
        self,
        db: AsyncSession,
        version_id: uuid.UUID,
        first_ordinal: int,
        prepared: PreparedImport,
        stored: StoredFiles,
        context: ImportContext,
    ) -> None:
        """Write every prepared file as a batch of a draft the caller has locked or created.

        Args:
            db: The caller's session.
            version_id: The draft.
            first_ordinal: The source order of the first file.
            prepared: The import that passed.
            stored: Its files.
            context: Who imports, for which task and when.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: Writing failed; the caller rolls back.
        """
        imports = DatasetImportRepository(db)
        for index, file in enumerate(prepared.files):
            batch_id = uuid.uuid4()
            salt = new_salt()
            evidence_index = file.plan.evidence_index
            await imports.add_batch(
                {
                    "id": batch_id,
                    "dataset_version_id": version_id,
                    "source_ordinal": first_ordinal + index,
                    "source_name": file.upload.filename,
                    "source_byte_size": file.upload.byte_size,
                    "source_digest": source_digest(self._key, salt, file.upload.sha256),
                    "source_digest_salt": salt,
                    "source_ref": stored.sources[index].object_key,
                    "record_path": prepared.record_path,
                    "preprocessing_version": PREPROCESSING_VERSION,
                    "item_count": file.item_count,
                    "classification_manifest": write_manifest(
                        StoredClassification(file.plan.classification)
                    ),
                    "content_digests": file.content_digests,
                    "review_outcome": file.plan.review.outcome,
                    "review_basis": _stored_basis(file.plan.review),
                    "review_evidence": (
                        None
                        if evidence_index is None
                        else _document(stored.evidence[evidence_index])
                    ),
                    "reviewed_by_user_id": context.account_id,
                    "reviewed_at": context.now,
                    "missing_answer_count": file.missing_answer_count,
                    "missing_answer_rows": list(file.missing_answer_rows),
                    "public_column_facts": stored_facts(file.column_facts),
                    "created_at": context.now,
                }
            )
            await self._write_items(db, batch_id, file, context.now)

    async def _write_items(
        self, db: AsyncSession, batch_id: uuid.UUID, file: PreparedFile, now: datetime
    ) -> None:
        imports, private = DatasetImportRepository(db), PrivateItemRepository(db)
        batches: Iterator[list[ItemParts]] = file.spool.batches(self._batch_rows, WRITE_BATCH_BYTES)
        while rows := await to_thread.run_sync(next, batches, None):
            # Version 4 identifiers, so they do not tell the order of the records.
            ids = [uuid.uuid4() for _ in rows]
            await imports.add_items(
                batch_id,
                [
                    {"item_id": item_id, "row_no": row.row_no, "payload": row.public}
                    for item_id, row in zip(ids, rows, strict=True)
                ],
                now,
            )
            await private.add(
                [
                    {
                        "item_id": item_id,
                        "split": row.split,
                        "answer": row.answer,
                        "other": row.other,
                    }
                    for item_id, row in zip(ids, rows, strict=True)
                ],
                now,
            )
