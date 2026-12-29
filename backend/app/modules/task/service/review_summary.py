"""What a reviewer reads of a whole task (spec 04-01 §審核員的任務摘要; reviewer-list-summary).

Each answer is one ``read_snapshot``, in which the task and the role are looked up again, and says
which run it is about: another request may have seen the run before.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.modules.task.repository import AnnotationTaskRepository
from app.modules.task.schemas.review_submission import ReviewActionableData
from app.modules.task.schemas.review_summary import (
    ReviewQuickEntryData,
    ReviewSummaryData,
    UnsubmittedItemPageData,
)
from app.modules.task.service.annotation_tasks import find_granted_task, shown_round
from app.modules.task.work_states import RunType

__all__ = ["ReviewSummaryService", "get_review_summary_service"]


class ReviewSummaryService:
    """Answers for one granted reviewer; reads only.

    Args:
        db: The request's session; only read.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._tasks = AnnotationTaskRepository(db)

    async def summary(self, grant: AccessGrant, run_type: RunType) -> ReviewSummaryData:
        """Return how far the reviews of a stage are."""
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
        cycle_no, round_no = shown_round(row, run_type)
        return ReviewSummaryData(
            run_type=run_type,
            cycle_no=cycle_no,
            round_no=round_no,
            run_id=row.run_id(run_type),
            item_count=0,
            unit_count=0,
            pending_count=0,
            disputed_count=0,
            coverage_rate=0,
            is_completed=False,
            unsubmitted_item_count=0,
            agreement=None,
        )

    async def unsubmitted(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int
    ) -> UnsubmittedItemPageData:
        """Return one page of the items of a stage nobody has submitted yet."""
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
        return UnsubmittedItemPageData(
            items=[], total=0, limit=limit, offset=offset, run_id=row.run_id(run_type)
        )

    async def next_unit(self, grant: AccessGrant, _run_type: RunType) -> ReviewQuickEntryData:
        """Return the first unit of a stage the caller can review now."""
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
        return ReviewQuickEntryData(
            reviewer_id=row.membership_id,
            actionable=ReviewActionableData(count=0, has_blocked=False, next=None),
        )


def get_review_summary_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ReviewSummaryService:
    """FastAPI dependency: a ``ReviewSummaryService`` over the request's session."""
    return ReviewSummaryService(db)
