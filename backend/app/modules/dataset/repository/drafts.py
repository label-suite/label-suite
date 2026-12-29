"""Copying, changing and deleting the rows of a draft inside the database.

Copies are ``INSERT … SELECT`` statements, so no value passes through the program and no content
is read here. The public part is read by ``public_contents``; protected rows are copied, changed
and deleted by ``private_items``.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, TypedDict

from sqlalchemy import (
    ColumnElement,
    Delete,
    Select,
    String,
    Uuid,
    bindparam,
    delete,
    exists,
    func,
    insert,
    literal,
    select,
    type_coerce,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import constant
from app.modules.dataset.models import Dataset, DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.repository.json_text import JsonText

__all__ = [
    "DatasetDraftRepository",
    "FileReference",
    "PublicUpdate",
    "file_references_of",
    "public_deletions",
]

_COPIED_BATCH_COLUMNS = (
    "source_name",
    "source_byte_size",
    "source_digest",
    "source_digest_salt",
    "source_ref",
    "record_path",
    "preprocessing_version",
    "item_count",
    "classification_manifest",
    "content_digests",
    "review_outcome",
    "review_basis",
    "review_evidence",
    "reviewed_by_user_id",
    "reviewed_at",
    "missing_answer_count",
    "missing_answer_rows",
    "public_column_facts",
)
"""What a kept batch takes over unchanged, its digest and salt included: the file is the same."""


class PublicUpdate(TypedDict):
    """The new public part of one item, as JSON text."""

    item_id: uuid.UUID
    payload: str


@dataclass(frozen=True)
class FileReference:
    """The stored objects one batch refers to."""

    source_ref: str = field(repr=False)
    evidence_ref: str | None = field(repr=False)

    @classmethod
    def from_batch(cls, source_ref: str, evidence: Mapping[str, Any] | None) -> "FileReference":
        """Return the references of one row of ``file_references_of``."""
        return cls(source_ref, None if evidence is None else evidence["object_key"])


def file_references_of(
    dataset_id: uuid.UUID, version_id: uuid.UUID, *, inside: bool
) -> Select[str, dict[str, Any] | None]:
    """Return the query for the objects of one version, or of all the others of its dataset."""
    of_version = DatasetVersion.id == version_id
    return (
        select(DatasetImportBatch.source_ref, DatasetImportBatch.review_evidence)
        .join(DatasetVersion, DatasetVersion.id == DatasetImportBatch.dataset_version_id)
        .where(DatasetVersion.dataset_id == dataset_id, of_version if inside else ~of_version)
    )


def public_deletions(version_id: uuid.UUID) -> tuple[Delete, Delete]:
    """Return what deletes a version's items and then its batches."""
    batches = select(DatasetImportBatch.id).where(
        DatasetImportBatch.dataset_version_id == version_id
    )
    return (
        delete(DatasetItem).where(DatasetItem.dataset_import_batch_id.in_(batches)),
        delete(DatasetImportBatch).where(DatasetImportBatch.dataset_version_id == version_id),
    )


def _new_item_id(dialect: str) -> ColumnElement[Any]:
    """Return an expression that gives every copied row its own version 4 identifier."""
    if dialect == "postgresql":
        return func.gen_random_uuid()
    # SQLite has no such function; SQLAlchemy keeps a Uuid there as 32 hex digits.
    variant = func.substr("89ab", 1 + func.abs(func.random() % 4), 1)
    digits = (
        func.hex(func.randomblob(6), type_=String)
        + "4"
        + func.substr(func.hex(func.randomblob(2)), 2, type_=String)
        + variant
        + func.substr(func.hex(func.randomblob(2)), 2, type_=String)
        + func.hex(func.randomblob(6), type_=String)
    )
    return type_coerce(func.lower(digits), Uuid())


class DatasetDraftRepository:
    """Changes drafts in the caller's transaction.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def lock_dataset(self, dataset_id: uuid.UUID) -> None:
        """Lock a dataset until the transaction ends, so that only one draft is opened."""
        await self._db.execute(
            update(Dataset).where(Dataset.id == dataset_id).values(created_at=Dataset.created_at)
        )

    async def newest(self, dataset_id: uuid.UUID) -> tuple[int, bool]:
        """Return the highest version number and whether the dataset has a draft."""
        number = await self._db.scalar(
            select(func.max(DatasetVersion.version_no)).where(
                DatasetVersion.dataset_id == dataset_id
            )
        )
        has_draft = await self._db.scalar(
            select(
                exists().where(
                    DatasetVersion.dataset_id == dataset_id,
                    DatasetVersion.state == constant("draft"),
                )
            )
        )
        return int(number or 0), bool(has_draft)

    async def batch_ids(self, version_id: uuid.UUID) -> dict[int, uuid.UUID]:
        """Return the batches of a version by source order."""
        rows = await self._db.execute(
            select(DatasetImportBatch.source_ordinal, DatasetImportBatch.id).where(
                DatasetImportBatch.dataset_version_id == version_id
            )
        )
        return {ordinal: batch_id for ordinal, batch_id in rows}

    async def copy_batch(
        self,
        source: uuid.UUID,
        target: uuid.UUID,
        version_id: uuid.UUID,
        ordinal: int,
        now: datetime,
    ) -> None:
        """Copy one batch and its public items into a draft; every item gets a new identifier."""
        table = DatasetImportBatch.__table__
        columns = [table.c[name] for name in _COPIED_BATCH_COLUMNS]
        await self._db.execute(
            insert(DatasetImportBatch).from_select(
                ["id", "dataset_version_id", "source_ordinal", "created_at", *columns],
                select(
                    literal(target, Uuid()),
                    literal(version_id, Uuid()),
                    literal(ordinal),
                    literal(now, table.c.created_at.type),
                    *columns,
                ).where(table.c.id == source),
                include_defaults=False,
            )
        )
        items = DatasetItem.__table__
        await self._db.execute(
            insert(DatasetItem).from_select(
                ["id", "dataset_import_batch_id", "created_at", "source_row_no", "public_payload"],
                select(
                    _new_item_id(self._db.get_bind().dialect.name),
                    literal(target, Uuid()),
                    literal(now, items.c.created_at.type),
                    items.c.source_row_no,
                    items.c.public_payload,
                ).where(items.c.dataset_import_batch_id == source),
                include_defaults=False,
            )
        )

    async def set_public(self, rows: Sequence[PublicUpdate]) -> None:
        """Replace the public part of the given items with one statement."""
        connection = await self._db.connection()
        await connection.execute(
            update(DatasetItem)
            .where(DatasetItem.id == bindparam("target_id", type_=Uuid()))
            .values(public_payload=bindparam("payload", type_=JsonText())),
            [{"target_id": row["item_id"], "payload": row["payload"]} for row in rows],
        )

    async def set_classification(
        self,
        batch_id: uuid.UUID,
        manifest: dict[str, Any],
        digests: dict[str, Any],
        facts: dict[str, Any] | None,
    ) -> None:
        """Replace a batch's classification, content digests and column facts."""
        await self._db.execute(
            update(DatasetImportBatch)
            .where(DatasetImportBatch.id == batch_id)
            .values(
                classification_manifest=manifest, content_digests=digests, public_column_facts=facts
            )
        )

    async def file_references(
        self, dataset_id: uuid.UUID, version_id: uuid.UUID, *, inside: bool
    ) -> list[FileReference]:
        """Return the objects the batches of one version, or of all the others, refer to."""
        rows = await self._db.execute(file_references_of(dataset_id, version_id, inside=inside))
        return [FileReference.from_batch(*row) for row in rows]

    async def delete_public(self, version_id: uuid.UUID) -> None:
        """Delete a draft's items and batches; its private rows are gone already."""
        for statement in public_deletions(version_id):
            await self._db.execute(statement)

    async def delete_version(self, version_id: uuid.UUID, dataset_id: uuid.UUID) -> None:
        """Delete an emptied draft, and its dataset when no other version is left."""
        await self._db.execute(delete(DatasetVersion).where(DatasetVersion.id == version_id))
        await self._db.execute(
            delete(Dataset).where(
                Dataset.id == dataset_id,
                ~exists().where(DatasetVersion.dataset_id == dataset_id),
            )
        )
