"""Who gets the review units nobody has (annotation-review-assignment D2).

One implementation over a sync session, for the requests (through ``AsyncSession.run_sync``) and
for the worker. The caller holds the lock of the run and owns the transaction. It never reads an
answer, the settings, a split or a ground truth, only the stage (Hard Rules 5 and 6).
"""

import uuid
from collections.abc import Sequence

from sqlalchemy.orm import Session

from app.modules.task.repository import ReviewHandOutRepository
from app.modules.task.review_distribution import (
    GRANULARITY,
    WaitingUnit,
    distribute,
    holders_of,
)
from app.modules.task.service.ready_roster import assignable, ready_roster
from app.modules.task.service.run_progress_reader import RunningRun

__all__ = ["can_review", "hand_out_one", "hand_out_waiting"]


def can_review(db: Session, task_id: uuid.UUID) -> list[uuid.UUID]:
    """Return the memberships that can be given a review now, in roster order.

    Raises:
        Exception: Whatever a read raises, unchanged.
    """
    return [row.membership_id for row in assignable(ready_roster(db, task_id))]


def hand_out_one(
    db: Session, task_id: uuid.UUID, run: RunningRun, unit: WaitingUnit
) -> tuple[uuid.UUID, ...]:
    """Give one unit to a reviewer; return them, or nothing when nobody can review.

    It sends the same statements in either case, and however many other units wait, because it
    runs while an annotator submits: how long that takes must not tell whether somebody reviews.

    Raises:
        Exception: Whatever the database raises, unchanged.
    """
    units, by = ReviewHandOutRepository(db), GRANULARITY[run.kind]
    reviewers = can_review(db, task_id)
    load = units.pending_load(run.id, by=by)
    reviews = units.item_reviews(run.id, [unit.item_id]) if by == "item" else []
    given = distribute([unit], reviewers, load, holders_of(reviews, reviewers), by=by)
    reviewer = given.get(unit.assignment_id)
    units.assign(reviewer, [unit.assignment_id])
    return () if reviewer is None else (reviewer,)


def hand_out_waiting(
    db: Session,
    task_id: uuid.UUID,
    run: RunningRun,
    *,
    limit: int | None = None,
) -> tuple[int, Sequence[uuid.UUID]]:
    """Give the units of the run that wait, at most ``limit``, by the rules of its stage.

    Returns:
        How many were given, and the reviewers who got them, each once.

    Raises:
        Exception: Whatever the database raises, unchanged.
    """
    units, by = ReviewHandOutRepository(db), GRANULARITY[run.kind]
    reviewers = can_review(db, task_id)
    waiting = units.waiting(run.id, limit) if reviewers else []
    if not waiting:
        return 0, ()
    items = list(dict.fromkeys(unit.item_id for unit in waiting))
    reviews = units.item_reviews(run.id, items) if by == "item" else []
    load = units.pending_load(run.id, by=by)
    given = distribute(waiting, reviewers, load, holders_of(reviews, reviewers), by=by)
    shares: dict[uuid.UUID, list[uuid.UUID]] = {}
    for assignment_id, reviewer in given.items():
        shares.setdefault(reviewer, []).append(assignment_id)
    for reviewer, assignment_ids in shares.items():
        units.assign(reviewer, assignment_ids)
    return len(given), tuple(shares)
