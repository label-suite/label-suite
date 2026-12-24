"""Recording that an account has read a guideline version (repository layer; B1, B5).

Whether somebody has confirmed is read with the guideline itself, in ``annotation_workspace``.
There is no way here to list confirmations, to change one or to delete one.
"""

import uuid
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import dialect_insert
from app.modules.task.models import TaskGuidelineConfirmation

__all__ = ["GuidelineConfirmationRepository"]


class GuidelineConfirmationRepository:
    """Adds confirmations; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, user_id: uuid.UUID, version_id: uuid.UUID, now: datetime) -> None:
        """Add a confirmation, or leave the one that is there as it is.

        Two requests at once end in one row: the unique key decides, not a look beforehand.

        Args:
            user_id: The account that has read it.
            version_id: The guideline version.
            now: When it confirmed.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; the caller rolls back.
        """
        await self._session.execute(
            dialect_insert(self._session, TaskGuidelineConfirmation)
            .values(
                id=uuid.uuid4(), user_id=user_id, guideline_version_id=version_id, confirmed_at=now
            )
            .on_conflict_do_nothing(index_elements=["user_id", "guideline_version_id"])
        )
