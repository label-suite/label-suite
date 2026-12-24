"""Who reviews which unit, and when that changes (spec 04-02 §審核指派; design D1, D2, D4).

A unit begins with the first submission of its slot, and everything that can change who reviews
does the same thing: it hands out all pending units of the run in progress that nobody has. A
submission, a reviewer who leaves, comes back or joins only differ in what they do before. No role
can choose: ``ReviewAssignment`` is the only one that assigns.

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

from app.modules.task.repository import (
    ReviewDraftRepository,
    ReviewRosterRepository,
    ReviewUnitRepository,
    TrialRoundRepository,
)
from app.modules.task.review_distribution import GRANULARITY, distribute, holders_of
from app.modules.task.service.ready_roster import assignable, ready_roster
from app.modules.task.service.run_progress_reader import RunningRun, running_run
from app.modules.task.statuses import as_task_status

if TYPE_CHECKING:
    from app.modules.task.service.member_lapse import AfterCommit, MembershipLapse

__all__ = ["ReviewAssignment", "ReviewerWorkRelease", "after_reviews_assigned"]

_log = logging.getLogger(__name__)


def after_reviews_assigned(
    task_id: uuid.UUID, run_id: uuid.UUID, reviewers: tuple[uuid.UUID, ...]
) -> None:
    """Take note that these reviewers got new work; the place for #740 to tell them.

    It is called after the commit and must not raise. It is not told which items, or how many.
    """
    _log.info("reviews assigned: reviewers=%d", len(reviewers))


class ReviewAssignment:
    """Assigns the reviews of one change, in the caller's transaction; never commits.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._units = ReviewUnitRepository(db)
        self._rounds = TrialRoundRepository(db)
        self._news: list[tuple[uuid.UUID, uuid.UUID, tuple[uuid.UUID, ...]]] = []

    async def unit_submitted(
        self, task_id: uuid.UUID, run: RunningRun, assignment_id: uuid.UUID
    ) -> tuple[uuid.UUID, ...]:
        """Begin the unit of a slot and assign it; only for the slot's first submission.

        Args:
            task_id: The task.
            run: The run of the slot, which is in progress.
            assignment_id: The slot, whose answer and event are written.

        Returns:
            The reviewers who got new work, each once; empty when nobody can review.

        Raises:
            sqlalchemy.exc.IntegrityError: The slot has a unit already, an error of the caller.
            Exception: Whatever the database raises, unchanged.
        """
        await self._units.lock_run(run.id)
        await self._units.add(task_id, run.id, assignment_id)
        return await self._hand_out(task_id, run)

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
        status = as_task_status(await self._rounds.task_status(task_id))
        if status == "draft":
            return ()
        if joined:
            await ReviewRosterRepository(self._db).append(task_id, membership_id)
        run = running_run(status, await self._rounds.current_cycle(task_id))
        if run is None:
            return ()
        await self._units.lock_run(run.id)
        return await self._hand_out(task_id, run)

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
        status = as_task_status(await self._rounds.task_status(task_id))
        run = running_run(status, await self._rounds.current_cycle(task_id))
        if run is None:
            return ()
        await self._units.lock_run(run.id)
        # The units first: a draft that is being saved holds its unit, so it is there to end now.
        released = await self._units.release(run.id, membership_id)
        await ReviewDraftRepository(self._db).invalidate(membership_id, released, at)
        return await self._hand_out(task_id, run)

    def announce(self) -> None:
        """Tell who got new work, after the caller has committed; it never raises."""
        news, self._news = self._news, []
        for told in news:
            try:
                after_reviews_assigned(*told)
            except Exception:
                _log.exception("telling who got new reviews failed")

    async def _hand_out(self, task_id: uuid.UUID, run: RunningRun) -> tuple[uuid.UUID, ...]:
        """Assign everything of the locked run that waits, by the rules of its stage."""
        reviewers = [row.membership_id for row in assignable(await ready_roster(self._db, task_id))]
        waiting = await self._units.waiting(run.id) if reviewers else []
        if not waiting:
            return ()
        by = GRANULARITY[run.kind]
        reviews = await self._units.item_reviews(run.id) if by == "item" else []
        given = distribute(
            waiting,
            reviewers,
            await self._units.pending_load(run.id, by=by),
            holders_of(reviews, reviewers),
            by=by,
        )
        shares: dict[uuid.UUID, list[uuid.UUID]] = {}
        for assignment_id, reviewer in given.items():
            shares.setdefault(reviewer, []).append(assignment_id)
        for reviewer, assignment_ids in shares.items():
            await self._units.assign(reviewer, assignment_ids)
        self._news.append((task_id, run.id, tuple(shares)))
        return tuple(shares)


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
