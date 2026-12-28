"""Public halves that no source file could have given, for tests of what reads them (#773).

The import refuses a number that does not fit a double, but what is stored already has to stay
readable. ``store_public_text`` changes one item of a draft; a sealed version refuses it.
"""

import uuid

from sqlalchemy import type_coerce, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetItem
from app.modules.dataset.repository import JsonText

__all__ = ["store_public_text"]


async def store_public_text(db: AsyncSession, item_id: uuid.UUID, text: str) -> None:
    """Replace the public half of a draft's item with ``text``, valid JSON, and commit."""
    await db.execute(
        update(DatasetItem)
        .where(DatasetItem.id == item_id)
        .values(public_payload=type_coerce(text, JsonText()))
    )
    await db.commit()
