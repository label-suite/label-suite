"""Doing the background work of the reviews with small limits (review-assignment 7.5).

It runs over the worker's own database, as the Celery tasks do, which only add the log line.
"""

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.service.review_backlog import (
    BacklogLimits,
    ReviewBacklogService,
    ReviewRun,
)
from tests.support.review_floor import Floor

__all__ = ["clear_run", "daily_pass"]


def clear_run(worker: LabelSuiteCelery, floor: Floor, limits: BacklogLimits) -> int:
    """Do the job of the floor's run; return how many units were given."""
    with worker_session(worker) as db:
        run = ReviewRun(floor.ready.id, floor.work.run_id)
        return ReviewBacklogService(db, limits).clear(run)


def daily_pass(worker: LabelSuiteCelery, limits: BacklogLimits) -> int:
    """Do one pass of the daily work; return how many units were given."""
    with worker_session(worker) as db:
        return ReviewBacklogService(db, limits).clear_all()
