"""Where a version came from, for the task module to show its project leader."""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.repository import DatasetLineageRepository, VersionLineage
from app.modules.dataset.service.whole_version import whole_version

__all__ = ["VersionLineage", "version_lineage"]


async def version_lineage(db: AsyncSession, version_id: uuid.UUID) -> VersionLineage | None:
    """Return a version's identity, digests and source files; it only reads.

    Args:
        db: The caller's session.
        version_id: The version the task is bound to now. Its parent is told by its number
            alone, so nothing of an older version can be read.

    Returns:
        The lineage, or ``None`` when there is no such version.

    Raises:
        DatasetVersionGoneError: The version lost its content meanwhile.
    """
    async with whole_version(db, version_id):
        return await DatasetLineageRepository(db).lineage(version_id)
