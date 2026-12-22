"""Prepare datasets for the integration tests through the real import (dataset-import D6).

Nothing here inserts a row by hand: the files are read, split and written by the production
services, so a value that ends up in the wrong place fails a test instead of hiding in a
fixture. The content is always made up; ``CANARIES`` marks one string per kind of protected
data, so that a leak names what leaked.
"""

import hashlib
import io
import json
import secrets
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor
from app.core.upload_storage import UploadStorage
from app.modules.dataset.classification import (
    ColumnNeeds,
    FileClassification,
    FileReview,
)
from app.modules.dataset.import_plan import FilePlan, ImportPlan, UploadedFile
from app.modules.dataset.models import DatasetImportBatch, DatasetItem
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.dataset.service.importing import DatasetImportService, ImportContext
from app.modules.dataset.service.sealing import SealedVersion
from app.modules.dataset.value_sets import ReviewOutcome
from app.modules.task.guideline_attachments import GUIDELINE_ATTACHMENT_POLICY

DIGEST_KEY = SecretStr(secrets.token_urlsafe(48))
"""One digest key per test process; never a value that could be mistaken for a real one."""

WHEN = datetime(2026, 12, 22, 9, 0, tzinfo=UTC)

CANARIES = {
    "answer": "CANARY-ANSWER-7f3a",
    "other": "CANARY-PERSONAL-91bc",
    "answer_column": "CANARY-ANSWER-COLUMN",
    "split_column": "CANARY-SPLIT-COLUMN",
    "other_column": "CANARY-PERSONAL-COLUMN",
    "basis": "CANARY-BASIS",
    "evidence_name": "CANARY-EVIDENCE-NAME.md",
    "evidence": "CANARY-EVIDENCE-CONTENT",
}


@dataclass(frozen=True)
class SourceFile:
    """One made-up source file with its declarations."""

    content: bytes
    classification: FileClassification
    name: str = "made-up.json"
    review: FileReview = FileReview("deidentified_before_upload", "The content is made up.")
    evidence: tuple[str, bytes] | None = None


def source_file(
    records: Sequence[Any] | bytes,
    *,
    public: Sequence[str] = (),
    answer: Sequence[str] = (),
    split: Sequence[str] = (),
    other: Sequence[str] = (),
    outcome: ReviewOutcome = "deidentified_before_upload",
    basis: str = "The content is made up.",
    evidence: tuple[str, bytes] | None = None,
    name: str = "made-up.json",
) -> SourceFile:
    """Return a file of ``records`` (or raw bytes) classified by the four lists."""
    content = records if isinstance(records, bytes) else json.dumps(records).encode()
    classification = FileClassification(tuple(public), tuple(answer), tuple(split), tuple(other))
    return SourceFile(content, classification, name, FileReview(outcome, basis), evidence)


def canary_file(rows: int = 3) -> SourceFile:
    """Return a file with every kind of protected data, each marked by its own canary."""
    names = CANARIES
    records = [
        {
            "text": f"public text {row}",
            names["answer_column"]: names["answer"],
            names["split_column"]: "test",
            names["other_column"]: names["other"],
        }
        for row in range(1, rows + 1)
    ]
    return source_file(
        records,
        public=["text"],
        answer=[names["answer_column"]],
        split=[names["split_column"]],
        other=[names["other_column"]],
        outcome="sensitive_fields_protected",
        basis=names["basis"],
        evidence=(names["evidence_name"], names["evidence"].encode()),
    )


def uploaded(name: str, content: bytes) -> UploadedFile:
    """Return a received file as the form hands it on."""
    return UploadedFile(
        name, io.BytesIO(content), len(content), hashlib.sha256(content).hexdigest()
    )


@dataclass(frozen=True)
class Upload:
    """Files and declarations, ready for ``DatasetImportService``."""

    files: list[UploadedFile]
    evidence: list[UploadedFile]
    plan: ImportPlan


def upload(
    files: Sequence[SourceFile],
    record_source: Sequence[str | int] = (),
    needs: ColumnNeeds | None = None,
) -> Upload:
    """Turn made-up files into what the import service takes."""
    evidence: list[UploadedFile] = []
    plans: list[FilePlan] = []
    for file in files:
        index = None
        if file.evidence is not None:
            index = len(evidence)
            evidence.append(uploaded(*file.evidence))
        plans.append(FilePlan(file.classification, file.review, index))
    plan = ImportPlan(tuple(record_source), tuple(plans), needs or ColumnNeeds())
    return Upload([uploaded(file.name, file.content) for file in files], evidence, plan)


def import_service(root: Path, *, batch_rows: int = 5_000) -> DatasetImportService:
    """Return the production service over the upload storage at ``root``."""
    return DatasetImportService(
        UploadStorage(root), DIGEST_KEY, GUIDELINE_ATTACHMENT_POLICY, batch_rows=batch_rows
    )


def import_context(user_id: uuid.UUID, **changes: Any) -> ImportContext:
    """Return a context for a made-up task."""
    context = ImportContext(user_id, AuditActor.user(user_id, "user"), uuid.uuid4(), WHEN)
    return replace(context, **changes)


@dataclass(frozen=True)
class Imported:
    """One imported dataset."""

    dataset_id: uuid.UUID
    version_id: uuid.UUID
    context: ImportContext


async def import_draft(
    db: AsyncSession,
    root: Path,
    user_id: uuid.UUID,
    files: Sequence[SourceFile],
    *,
    record_source: Sequence[str | int] = (),
    needs: ColumnNeeds | None = None,
    batch_rows: int = 5_000,
) -> Imported:
    """Import ``files`` as the first version of a new dataset, commit, and leave it a draft."""
    service = import_service(root, batch_rows=batch_rows)
    sent = upload(files, record_source, needs)
    assert service.check(sent.files, sent.evidence, sent.plan) == []
    dataset_id = uuid.uuid4()
    context = import_context(user_id)
    with await service.prepare(sent.files, sent.plan) as prepared:
        stored = await service.store(prepared, sent.evidence, dataset_id)
        version_id = await service.write_draft(db, prepared, stored, dataset_id, context)
        await db.commit()
        stored.retain()
    return Imported(dataset_id, version_id, context)


async def import_dataset(
    db: AsyncSession,
    root: Path,
    user_id: uuid.UUID,
    files: Sequence[SourceFile],
    *,
    record_source: Sequence[str | int] = (),
    needs: ColumnNeeds | None = None,
) -> tuple[Imported, SealedVersion]:
    """Import and seal ``files`` in one transaction, as creating a task does, and commit."""
    service = import_service(root)
    sent = upload(files, record_source, needs)
    dataset_id = uuid.uuid4()
    context = import_context(user_id)
    with await service.prepare(sent.files, sent.plan) as prepared:
        stored = await service.store(prepared, sent.evidence, dataset_id)
        sealed = await service.write(db, prepared, stored, dataset_id, context)
        await db.commit()
        stored.retain()
    return Imported(dataset_id, sealed.version_id, context), sealed


@dataclass(frozen=True)
class StoredItem:
    """One item as stored, public and protected side by side; for assertions only."""

    ordinal: int
    row_no: int
    item_id: uuid.UUID
    public: Any
    split: str | None
    answer: Any
    other: Any


async def stored_items(db: AsyncSession, version_id: uuid.UUID) -> list[StoredItem]:
    """Read every item of a version in source order."""
    rows = await db.execute(
        select(
            DatasetImportBatch.source_ordinal,
            DatasetItem.source_row_no,
            DatasetItem.id,
            DatasetItem.public_payload,
            DatasetItemPrivate.declared_split,
            DatasetItemPrivate.hidden_answer,
            DatasetItemPrivate.protected_payload,
        )
        .join(DatasetItem, DatasetItem.dataset_import_batch_id == DatasetImportBatch.id)
        .join(DatasetItemPrivate, DatasetItemPrivate.dataset_item_id == DatasetItem.id)
        .where(DatasetImportBatch.dataset_version_id == version_id)
        .order_by(DatasetImportBatch.source_ordinal, DatasetItem.source_row_no)
    )
    return [StoredItem(*row) for row in rows]
