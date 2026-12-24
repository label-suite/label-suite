"""Who reviews which unit, and when that changes (spec 04-02 §審核指派; design D1, D2, D4).

A unit begins with the first submission of its slot, which gives it to a reviewer and does nothing
else: what waits from before is handed out after the response (``review_backlog``). A reviewer who
leaves, comes back or joins hands out all pending units of the run in progress that nobody has. No
role can choose: only ``review_hand_out`` decides who gets a unit.

- It works inside the caller's transaction and never commits. The run is locked last. After that
  nothing here, and nothing the caller still does, may wait for a task, a membership or a slot.
- The roster and the units are read after the lock is held, in statements of their own, so one that
  waited sees what the others did.
- Nobody to review is no error. The unit waits, and the next change that finds somebody takes it.
- It never reads an answer, the settings, a split or a ground truth, only the stage (Hard Rules 5
  and 6), and logs numbers alone.

``announce`` is for after the commit: it tells who has new work, once.
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.modules.task.repository import (
    ReviewDraftRepository,
    ReviewHandOutRepository,
    ReviewRosterRepository,
    read_current_cycle,
    read_task_status,
)
from app.modules.task.review_distribution import WaitingUnit
from app.modules.task.service.review_hand_out import hand_out_one, hand_out_waiting
from app.modules.task.service.run_progress_reader import RunningRun, running_run
from app.modules.task.statuses import TaskStatus, as_task_status

if TYPE_CHECKING:
    from app.modules.task.service.member_lapse import AfterCommit, MembershipLapse

__all__ = [
    "ReviewAssignment",
    "ReviewerWorkRelease",
    "after_reviews_assigned",
    "tell_of_new_reviews",
]

_log = logging.getLogger(__name__)


def after_reviews_assigned(
    task_id: uuid.UUID, run_id: uuid.UUID, reviewers: tuple[uuid.UUID, ...]
) -> None:
    """Take note that these reviewers got new work; the place for #740 to tell them.

    It is called after the commit and must not raise. It is not told which items, or how many.
    """
    _log.info("reviews assigned: reviewers=%d", len(reviewers))


def tell_of_new_reviews(
    task_id: uuid.UUID, run_id: uuid.UUID, reviewers: tuple[uuid.UUID, ...]
) -> None:
    """Tell ``after_reviews_assigned``, whose failure changes nothing any more."""
    try:
        after_reviews_assigned(task_id, run_id, reviewers)
    except Exception:
        _log.exception("telling who got new reviews failed")


class ReviewAssignment:
    """Assigns the reviews of one change, in the caller's transaction; never commits.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._news: list[tuple[uuid.UUID, uuid.UUID, tuple[uuid.UUID, ...]]] = []

    async def unit_submitted(
        self, task_id: uuid.UUID, run: RunningRun, assignment_id: uuid.UUID
    ) -> tuple[uuid.UUID, ...]:
        """Begin the unit of a slot and assign it; only for the slot's first submission.

        Other units that wait are left to the job that follows the response (``review_backlog``).
        What it does is the same whether anybody can review or not.

        Args:
            task_id: The task.
            run: The run of the slot, which is in progress.
            assignment_id: The slot, whose answer and event are written.

        Returns:
            The reviewer who got it; empty when nobody can review.

        Raises:
            sqlalchemy.exc.IntegrityError: The slot has a unit already, an error of the caller.
            Exception: Whatever the database raises, unchanged.
        """

        def begin(db: Session) -> tuple[uuid.UUID, ...]:
            units = ReviewHandOutRepository(db)
            units.lock_run(run.id)
            unit = WaitingUnit(assignment_id, units.add(task_id, run.id, assignment_id))
            return hand_out_one(db, task_id, run, unit)

        return self._note(task_id, run, await self._db.run_sync(begin))

    async def reviewer_available(
        self, task_id: uuid.UUID, membership_id: uuid.UUID, *, joined: bool
    ) -> tuple[uuid.UUID, ...]:
        """Let a reviewer who just became active take what nobody has.

        Args:
            task_id: The task, locked by the caller.
            membership_id: The reviewer's membership, active by now.
            joined: Whether it is new, and goes to the end of the roster once the task is no
                draft any more; one that was only enabled is where it was.

        Returns:
            The reviewers who got new work, each once.

        Raises:
            Exception: Whatever the database raises, unchanged.
        """
        status, run = await self._db.run_sync(_status_and_run, task_id)
        if status == "draft":
            return ()
        if joined:
            await ReviewRosterRepository(self._db).append(task_id, membership_id)
        if run is None:
            return ()

        def take(db: Session) -> tuple[uuid.UUID, ...]:
            ReviewHandOutRepository(db).lock_run(run.id)
            return tuple(hand_out_waiting(db, task_id, run)[1])

        return self._note(task_id, run, await self._db.run_sync(take))

    async def hand_over(
        self, task_id: uuid.UUID, membership_id: uuid.UUID, at: datetime
    ) -> tuple[uuid.UUID, ...]:
        """Give the pending units of a reviewer who left to the others.

        Units of earlier runs, and those the reviewer sent a review of, stay theirs. Their drafts
        on the units that go are ended.

        Args:
            task_id: The task, locked by the caller.
            membership_id: The reviewer's membership, not active any more.
            at: When they left.

        Returns:
            The reviewers who got new work, each once.

        Raises:
            Exception: Whatever the database raises, unchanged.
        """
        _, run = await self._db.run_sync(_status_and_run, task_id)
        if run is None:
            return ()

        def release(db: Session) -> list[uuid.UUID]:
            units = ReviewHandOutRepository(db)
            units.lock_run(run.id)
            return units.release(run.id, membership_id)

        # The units first: a draft that is being saved holds its unit, so it is there to end now.
        released = await self._db.run_sync(release)
        await ReviewDraftRepository(self._db).invalidate(membership_id, released, at)
        _, given = await self._db.run_sync(hand_out_waiting, task_id, run)
        return self._note(task_id, run, tuple(given))

    def announce(self) -> None:
        """Tell who got new work, after the caller has committed; it never raises."""
        news, self._news = self._news, []
        for told in news:
            tell_of_new_reviews(*told)

    def _note(
        self, task_id: uuid.UUID, run: RunningRun, reviewers: tuple[uuid.UUID, ...]
    ) -> tuple[uuid.UUID, ...]:
        """Keep who got new work until the commit."""
        if reviewers:
            self._news.append((task_id, run.id, reviewers))
        return reviewers


def _status_and_run(db: Session, task_id: uuid.UUID) -> tuple[TaskStatus, RunningRun | None]:
    """Return the task's status and its run in progress."""
    status = as_task_status(read_task_status(db, task_id))
    return status, running_run(status, read_current_cycle(db, task_id))


class ReviewerWorkRelease:
    """Hands over a lapsed reviewer's pending reviews; a ``MembershipLapseHandler``."""

    async def release(self, db: AsyncSession, lapse: MembershipLapse) -> AfterCommit | None:
        """Give the reviewer's pending units to the others in the caller's transaction.

        Args:
            db: The member change's session; written but never committed or rolled back.
            lapse: The membership that lapsed; only a ``reviewer`` one is acted on.

        Returns:
            What tells the reviewers of their new work, once the change is committed.

        Raises:
            Exception: Whatever the database raises; the member change rolls back as a whole.
        """
        if lapse.task_role != "reviewer":
            return None
        assignment = ReviewAssignment(db)
        await assignment.hand_over(lapse.task_id, lapse.membership_id, lapse.at)
        return assignment.announce
