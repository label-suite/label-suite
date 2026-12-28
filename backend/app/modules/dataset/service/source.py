"""What another module may know of a version: whether it can be used, and its items.

The task module binds a version, shows its total and draws from it through these functions.
Nothing here returns or selects content, a column name or anything that tells the test set;
of the missing answers it only says whether there are any.
"""

import uuid

from sqlalchemy import ColumnElement
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.repository import DatasetVersionRepository, VersionFacts, is_sealed
from app.modules.dataset.service.whole_version import whole_version

__all__ = [
    "VersionFacts",
    "sealed_version",
    "version_facts",
    "version_item_count",
    "version_item_ids",
]


def sealed_version(version_id: uuid.UUID) -> ColumnElement[bool]:
    """Return the condition under which a task may be bound to ``version_id``."""
    return is_sealed(version_id)


async def version_facts(db: AsyncSession, version_id: uuid.UUID) -> VersionFacts | None:
    """Return what decides whether a version can be published, or ``None`` without one."""
    return await DatasetVersionRepository(db).facts(version_id)


async def version_item_ids(db: AsyncSession, version_id: uuid.UUID) -> list[uuid.UUID]:
    """Return the identifiers of a version's items, by source file and row.

    Raises:
        DatasetVersionGoneError: The version lost its content meanwhile.
    """
    async with whole_version(db, version_id):
        return await DatasetVersionRepository(db).item_ids(version_id)


async def version_item_count(db: AsyncSession, version_id: uuid.UUID) -> int:
    """Return how many items a version has, as counted when its files were read.

    Raises:
        DatasetVersionGoneError: The version lost its content meanwhile.
    """
    async with whole_version(db, version_id):
        return await DatasetVersionRepository(db).item_count(version_id)
