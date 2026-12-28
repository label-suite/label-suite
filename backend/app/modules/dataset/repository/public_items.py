"""Reading the public half of single items (repository layer; B1, B5).

It selects ``dataset_item.public_payload`` alone, as text: a protected value is in another
table, and PostgreSQL's own JSON operators would refuse a record with ``U+0000`` anywhere.
"""

import uuid
from collections.abc import AsyncIterator, Collection, Iterator

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.modules.dataset.models import DatasetItem
from app.modules.dataset.repository.json_text import json_as_text

__all__ = ["PublicItemRepository", "SyncPublicItemRepository"]

_ROWS_AT_ONCE = 10
"""How many records are held as text at a time; one takes up to 1 MB."""


class PublicItemRepository:
    """Reads public content only.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def payloads(
        self, item_ids: Collection[uuid.UUID]
    ) -> AsyncIterator[tuple[uuid.UUID, str]]:
        """Yield each existing item with its public half as JSON text, in one statement."""
        rows = await self._db.stream(
            select(DatasetItem.id, json_as_text(DatasetItem.public_payload))
            .where(DatasetItem.id.in_(item_ids))
            .execution_options(yield_per=_ROWS_AT_ONCE)
        )
        async for item_id, payload in rows:
            yield item_id, payload


class SyncPublicItemRepository:
    """Reads the same in a worker.

    Args:
        db: The worker's sync session.
    """

    def __init__(self, db: Session) -> None:
        self._db = db

    def stored_payloads(self, item_ids: Collection[uuid.UUID]) -> Iterator[tuple[uuid.UUID, str]]:
        """Yield each existing item with its public half as JSON text, in one statement."""
        rows = self._db.execute(
            select(DatasetItem.id, json_as_text(DatasetItem.public_payload))
            .where(DatasetItem.id.in_(item_ids))
            .execution_options(yield_per=_ROWS_AT_ONCE)
        )
        yield from rows.tuples()
