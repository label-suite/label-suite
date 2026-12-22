"""Which stored files the batches refer to, for the daily sweep (worker, sync session)."""

import uuid
from collections.abc import Collection

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.dataset.models import DatasetImportBatch, DatasetVersion

__all__ = ["StoredReferenceRepository"]


class StoredReferenceRepository:
    """Reads the restricted storage keys of whole datasets; the values never leave the sweep.

    Args:
        db: The worker's session.
    """

    def __init__(self, db: Session) -> None:
        self._db = db

    def object_keys(self, dataset_ids: Collection[uuid.UUID]) -> set[str]:
        """Return every object key any batch of the given datasets refers to."""
        rows = self._db.execute(
            select(DatasetImportBatch.source_ref, DatasetImportBatch.review_evidence)
            .join(DatasetVersion, DatasetVersion.id == DatasetImportBatch.dataset_version_id)
            .where(DatasetVersion.dataset_id.in_(dataset_ids))
        )
        keys: set[str] = set()
        for source, evidence in rows:
            keys.add(source)
            if evidence is not None:
                keys.add(evidence["object_key"])
        return keys
