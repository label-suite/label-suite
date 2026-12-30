"""Who asks for an exception and what he may know of it (final-exceptions E7).

Reading an item and resolving it ask the same questions here, in the same order. Every active
project leader may resolve every exception, whether he annotated, reviewed or ruled on the unit or
not. Only what he still has to annotate himself is closed to him, and that is told before anything
of the item: whether somebody has resolved it is no part of the refusal.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.errors import NotFoundError
from app.modules.task.errors import ReviewOwnItemPendingError
from app.modules.task.repository import AnnotationTaskRepository, AnnotationTaskRow
from app.modules.task.repository.exceptions import ExceptionRepository, LocatedException
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.service.annotation_tasks import find_granted_task
from app.modules.task.work_states import RunType

__all__ = ["ExceptionViewerReader"]


class ExceptionViewerReader:
    """Finds the stage and the item of a project leader; reads only, in the caller's transaction.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._tasks = AnnotationTaskRepository(db)
        self._exceptions = ExceptionRepository(db)
        self._viewers = ReviewViewerRepository(db)

    async def stage(
        self, grant: AccessGrant, run_type: RunType
    ) -> tuple[AnnotationTaskRow, uuid.UUID]:
        """Return the task as its project leader sees it now, and the run of a stage.

        Raises:
            NotFoundError: He leads the task no longer, it cannot be seen any more, or the stage
                has no run.
            Exception: Whatever a read raises, unchanged.
        """
        row = await find_granted_task(self._tasks, grant)
        run_id = row.run_id(run_type)
        if run_id is None:
            raise NotFoundError
        return row, run_id

    async def locate(
        self, run_id: uuid.UUID, user_id: uuid.UUID, exception_id: str
    ) -> LocatedException:
        """Return an item that was left to the project leader; it may be resolved by now.

        Args:
            run_id: The run he looks at.
            user_id: His account.
            exception_id: The item, as it came.

        Raises:
            NotFoundError: The run has no such item, or its slot was excluded.
            ReviewOwnItemPendingError: He still has to annotate the item of the dataset himself.
            Exception: Whatever a read raises, unchanged.
        """
        try:
            wanted = uuid.UUID(exception_id)
        except ValueError:
            raise NotFoundError from None
        found = await self._exceptions.locate(run_id, wanted)
        if found is None:
            raise NotFoundError
        if await self._viewers.own_open_items(run_id, user_id, [found.dataset_item_id]):
            raise ReviewOwnItemPendingError
        return found
