"""Never handing on half of a version whose content went while it was read (#1295, D5).

A draft task is bound to a version nobody has used yet. When its files are replaced, that version
loses its content, and somebody may be in the middle of reading it. The state and the content go
in one transaction and the state only moves forward, so a version that is still sealed after the
last read was whole all along. Looking before the read would prove nothing, and a snapshot would
stay open for as long as the largest version takes to walk through.

Every public function that reads a version either does it inside ``whole_version`` or is in
``READS_FROZEN_VERSIONS``; ``tests/lint/test_dataset_version_readers.py`` compares them.
"""

import uuid
from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager

from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.errors import DatasetVersionGoneError
from app.modules.dataset.repository import DatasetVersionRepository

__all__ = ["READS_FROZEN_VERSIONS", "whole_version"]

_ITEMS_OF_A_RUN = (
    "items of a run, whose version is never deleted; preparing the search texts of a draft reads "
    "them too, and that is inside whole_version as a whole"
)
READS_FROZEN_VERSIONS: Mapping[str, str] = {
    "public_values": _ITEMS_OF_A_RUN,
    "iter_public_values": _ITEMS_OF_A_RUN,
    "from_public_values": _ITEMS_OF_A_RUN,
    "iter_public_lengths": _ITEMS_OF_A_RUN,
    "is_public_in_every_record": _ITEMS_OF_A_RUN,
    "version_column_facts": "only for the question of an item of a run",
    "version_facts": "one statement reads the state and the numbers, and the state is the answer",
}
"""The public functions that do not look again, and why."""


@asynccontextmanager
async def whole_version(db: AsyncSession, version_id: uuid.UUID) -> AsyncIterator[None]:
    """Make sure that a version still had all of its content when the block had read it.

    A block that fails is looked at as well: a row that is not there any more shows as many
    things, a missing key or a foreign key that points nowhere.

    Args:
        db: The session the block reads with. After a statement that failed it is rolled back,
            because nothing more can be asked in that transaction.
        version_id: The version the block reads.

    Raises:
        DatasetVersionGoneError: The version is not sealed; what was read must not be used.
        Exception: What the block raises, unchanged, when the version is still sealed.
    """
    try:
        yield
    except DatasetVersionGoneError:
        raise
    except Exception as error:
        if isinstance(error, DBAPIError):
            await db.rollback()
        if await _is_gone(db, version_id):
            raise DatasetVersionGoneError(version_id) from error
        raise
    if await _is_gone(db, version_id):
        raise DatasetVersionGoneError(version_id)


async def _is_gone(db: AsyncSession, version_id: uuid.UUID) -> bool:
    return await DatasetVersionRepository(db).state(version_id) == "content_deleted"
