"""Handing review units out (repository layer; annotation-review-assignment D2, D4).

The statements take a sync session: a request runs them through ``AsyncSession.run_sync`` and the
worker with its own, so both hand out in the same way. They begin with ``lock_run``, the last lock
of the transaction but for the units themselves: whoever holds it must not ask for a task, a
membership or a slot any more. Nothing here commits: the caller owns the transaction.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Integer, func, insert, literal, select, update
from sqlalchemy.orm import Session

from app.modules.task.models import (
    AnnotationReviewUnit,
    Task,
    TaskAnnotationAssignment,
    TaskRun,
)
from app.modules.task.repository.review_units import LIST_POSITION, SLOT_NO
from app.modules.task.review_distribution import Granularity, ItemReview, WaitingUnit

__all__ = ["BATCH", "PORTION", "ReviewHandOutRepository", "WaitingRun"]

BATCH = 500
"""How many units or items one statement names at most."""

PORTION = 2_000
"""How many units one transaction of the background work hands out at most."""


@dataclass(frozen=True, slots=True)
class WaitingRun:
    """A run with a unit nobody has, and when it began."""

    task_id: uuid.UUID
    run_id: uuid.UUID
    created_at: datetime


class ReviewHandOutRepository:
    """Writes who has ``annotation_review_unit``; never commits.

    Args:
        session: The caller's sync session. Every method passes a failed read or write on
            unchanged, as ``sqlalchemy.exc.SQLAlchemyError``.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def lock_run(self, run_id: uuid.UUID) -> None:
        """Lock the run, so that its units are handed out by one transaction after the other.

        Whoever waited reads the roster and the units in later statements, and sees what the
        others did. The lock is ``FOR NO KEY UPDATE``, which holds back nobody who adds work to
        the run. SQLite has no row locks; there the caller has written already and is the only
        writer.
        """
        self._session.execute(
            select(TaskRun.id).where(TaskRun.id == run_id).with_for_update(key_share=True)
        )

    def lock_run_by_writing(self, run_id: uuid.UUID) -> None:
        """Take the lock of ``lock_run`` as the first write of a transaction.

        The same value is written back, because on SQLite only a write holds others back.
        """
        self._session.execute(
            update(TaskRun)
            .where(TaskRun.id == run_id)
            .values(item_count=TaskRun.item_count)
            .execution_options(synchronize_session=False)
        )

    def add(self, task_id: uuid.UUID, run_id: uuid.UUID, assignment_id: uuid.UUID) -> uuid.UUID:
        """Add the unit of a slot that was submitted for the first time; return the slot's item.

        Nobody has the unit yet. Its item is taken from the slot in the same statement, here and
        nowhere else.

        Raises:
            sqlalchemy.exc.IntegrityError: The slot has a unit already.
            sqlalchemy.exc.NoResultFound: The run has no such slot.
        """
        slot = TaskAnnotationAssignment
        own = select(
            slot.id, slot.task_id, slot.task_run_id, slot.dataset_item_id, literal(0, Integer())
        ).where(slot.id == assignment_id, slot.task_id == task_id, slot.task_run_id == run_id)
        columns = ["assignment_id", "task_id", "run_id", "dataset_item_id", "review_version"]
        return self._session.scalars(
            insert(AnnotationReviewUnit)
            .from_select(columns, own)
            .returning(AnnotationReviewUnit.dataset_item_id)
        ).one()

    def has_waiting(self, run_id: uuid.UUID) -> bool:
        """Return whether the run has a unit nobody has, without a lock."""
        unit = AnnotationReviewUnit
        found = self._session.scalar(
            select(unit.assignment_id)
            .where(unit.run_id == run_id, unit.reviewer_membership_id.is_(None))
            .limit(1)
        )
        return found is not None

    def runs_with_waiting(self, after: WaitingRun | None, limit: int) -> list[WaitingRun]:
        """Return the next runs of current cycles with a unit nobody has, the oldest first.

        Each run is asked on its own for one such unit, never by a join with all the units.

        Args:
            after: The last one of the page before; ``None`` for the first page.
            limit: How many at most.
        """
        unit = AnnotationReviewUnit
        waits = (
            select(unit.assignment_id)
            .where(unit.run_id == TaskRun.id, unit.reviewer_membership_id.is_(None))
            .limit(1)
        )
        query = (
            select(TaskRun.task_id, TaskRun.id, TaskRun.created_at)
            .join(Task, Task.current_run_cycle_id == TaskRun.task_run_cycle_id)
            .where(waits.scalar_subquery().is_not(None))
            .order_by(TaskRun.created_at, TaskRun.id)
            .limit(limit)
        )
        if after is not None:
            query = query.where(
                (TaskRun.created_at > after.created_at)
                | ((TaskRun.created_at == after.created_at) & (TaskRun.id > after.run_id))
            )
        return [WaitingRun(*row) for row in self._session.execute(query).tuples()]

    def waiting(self, run_id: uuid.UUID, limit: int | None) -> list[WaitingUnit]:
        """Return the units of the run nobody has, in list order; at most ``limit`` of them."""
        unit = AnnotationReviewUnit
        rows = self._session.execute(
            select(unit.assignment_id, unit.dataset_item_id)
            .where(unit.run_id == run_id, unit.reviewer_membership_id.is_(None))
            .order_by(LIST_POSITION, SLOT_NO)
            .limit(limit)
        )
        return [WaitingUnit(*row) for row in rows.tuples()]

    def pending_load(self, run_id: uuid.UUID, *, by: Granularity) -> dict[uuid.UUID, int]:
        """Return how many pending units, or items with one, each reviewer has in the run."""
        unit = AnnotationReviewUnit
        amount = func.count() if by == "unit" else func.count(unit.dataset_item_id.distinct())
        query = select(unit.reviewer_membership_id, amount).select_from(unit)
        rows = self._session.execute(
            query.where(
                unit.run_id == run_id,
                unit.reviewer_membership_id.is_not(None),
                unit.review_version == 0,
            ).group_by(unit.reviewer_membership_id)
        )
        return {who: count for who, count in rows.tuples() if who is not None}

    def item_reviews(self, run_id: uuid.UUID, item_ids: Sequence[uuid.UUID]) -> list[ItemReview]:
        """Return the units of these items that somebody has; those of one item in list order."""
        unit = AnnotationReviewUnit
        query = (
            select(unit.dataset_item_id, unit.reviewer_membership_id, unit.reviewed_at)
            .where(unit.run_id == run_id, unit.reviewer_membership_id.is_not(None))
            .order_by(SLOT_NO)
        )
        found: list[ItemReview] = []
        for start in range(0, len(item_ids), BATCH):
            batch = item_ids[start : start + BATCH]
            rows = self._session.execute(query.where(unit.dataset_item_id.in_(batch)))
            found += [
                ItemReview(item_id, reviewer, reviewed_at)
                for item_id, reviewer, reviewed_at in rows.tuples()
                if reviewer is not None
            ]
        return found

    def assign(self, reviewer: uuid.UUID | None, assignment_ids: Sequence[uuid.UUID]) -> None:
        """Make these units, which nobody has, the reviewer's; ``None`` leaves them as they are."""
        unit = AnnotationReviewUnit
        for start in range(0, len(assignment_ids), BATCH):
            self._session.execute(
                update(unit)
                .where(
                    unit.assignment_id.in_(assignment_ids[start : start + BATCH]),
                    unit.reviewer_membership_id.is_(None),
                )
                .values(reviewer_membership_id=reviewer)
                .execution_options(synchronize_session=False)
            )

    def release(self, run_id: uuid.UUID, membership_id: uuid.UUID) -> list[uuid.UUID]:
        """Take the reviewer off their pending units of the run and return these.

        A unit a review was sent of stays theirs.
        """
        unit = AnnotationReviewUnit
        released = self._session.scalars(
            update(unit)
            .where(
                unit.run_id == run_id,
                unit.reviewer_membership_id == membership_id,
                unit.review_version == 0,
            )
            .values(reviewer_membership_id=None)
            .returning(unit.assignment_id)
            .execution_options(synchronize_session=False)
        )
        return list(released)
