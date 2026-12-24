"""Writing a dataset draft: the dataset, its version, its batches and their public items.

Nothing here commits. Items are written with Core in one statement per batch of rows, so the
number of statements follows the batches and not the records.
"""

import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any, TypedDict

from sqlalchemy import bindparam, insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import Dataset, DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.repository.json_text import JsonText

__all__ = ["DatasetImportRepository", "ItemRow"]


class ItemRow(TypedDict):
    """One public item to write; ``payload`` is JSON text."""

    item_id: uuid.UUID
    row_no: int
    payload: str


class DatasetImportRepository:
    """Adds the rows of an import to the caller's transaction.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def add_dataset(self, dataset_id: uuid.UUID, user_id: uuid.UUID, now: datetime) -> None:
        """Add a dataset created by ``user_id``."""
        await self._db.execute(
            insert(Dataset).values(id=dataset_id, created_by_user_id=user_id, created_at=now)
        )

    async def add_draft(
        self,
        version_id: uuid.UUID,
        dataset_id: uuid.UUID,
        version_no: int,
        digest_salt: str,
        now: datetime,
        user_id: uuid.UUID,
        parent_version_id: uuid.UUID | None = None,
    ) -> None:
        """Add a draft version that ``user_id`` imports.

        Raises:
            sqlalchemy.exc.IntegrityError: The dataset already has a draft or this number.
        """
        await self._db.execute(
            insert(DatasetVersion).values(
                id=version_id,
                dataset_id=dataset_id,
                version_no=version_no,
                parent_version_id=parent_version_id,
                state="draft",
                digest_salt=digest_salt,
                created_at=now,
                imported_by_user_id=user_id,
            )
        )

    async def add_batch(self, values: dict[str, Any]) -> None:
        """Add one import batch; ``values`` names the columns of ``dataset_import_batch``."""
        await self._db.execute(insert(DatasetImportBatch).values(values))

    async def add_items(self, batch_id: uuid.UUID, rows: Sequence[ItemRow], now: datetime) -> None:
        """Add the public items of one batch with one statement."""
        statement = insert(DatasetItem).values(
            id=bindparam("item_id"),
            dataset_import_batch_id=batch_id,
            source_row_no=bindparam("row_no"),
            public_payload=bindparam("payload", type_=JsonText()),
            created_at=now,
        )
        # On the connection: the session would first take every row through the ORM.
        connection = await self._db.connection()
        await connection.execute(statement, list(rows))
