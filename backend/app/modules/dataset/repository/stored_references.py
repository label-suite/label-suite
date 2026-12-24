"""Which stored files the batches refer to, for the daily sweep (worker, sync session)."""

import uuid
from collections.abc import Collection

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.dataset.models import DatasetImportBatch, DatasetVersion

__all__ = ["StoredReferenceRepository"]

_BATCH_LENGTH = 32
"""A stored key starts with its batch, 32 hexadecimal digits."""


class StoredReferenceRepository:
    """Reads restricted storage keys of datasets; the values never leave the sweep.

    Args:
        db: The worker's session.
    """

    def __init__(self, db: Session) -> None:
        self._db = db

    def object_keys(self, dataset_ids: Collection[uuid.UUID], batches: Collection[str]) -> set[str]:
        """Return the object keys in these stored batches that the given datasets refer to.

        Every version of a dataset counts, a draft as well. There may be any number of them, and
        many may keep the same file, so each key is read once and no other key is read.

        Args:
            dataset_ids: Whose import batches are asked.
            batches: The stored batches at hand, the part of an object key before the hyphen.
        """
        document = DatasetImportBatch.review_evidence["object_key"].as_string()
        keys: set[str] = set()
        for key in (DatasetImportBatch.source_ref, document):
            keys.update(
                self._db.scalars(
                    select(key)
                    .distinct()
                    .join(
                        DatasetVersion, DatasetVersion.id == DatasetImportBatch.dataset_version_id
                    )
                    .where(
                        DatasetVersion.dataset_id.in_(dataset_ids),
                        func.substr(key, 1, _BATCH_LENGTH).in_(batches),
                    )
                )
            )
        return keys
