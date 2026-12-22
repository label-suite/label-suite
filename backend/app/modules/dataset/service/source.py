"""What another module may know of a version: that it is sealed and how many items it has.

The task module binds a version and shows its total through these functions. Nothing here
returns or selects content, a column name or anything that tells the test set.
"""

import uuid

from sqlalchemy import ColumnElement
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.repository import DatasetVersionRepository, is_sealed

__all__ = ["sealed_version", "version_item_count"]


def sealed_version(version_id: uuid.UUID) -> ColumnElement[bool]:
    """Return the condition under which a task may be bound to ``version_id``."""
    return is_sealed(version_id)


async def version_item_count(db: AsyncSession, version_id: uuid.UUID) -> int:
    """Return how many items a version has, as counted when its files were read."""
    return await DatasetVersionRepository(db).item_count(version_id)
