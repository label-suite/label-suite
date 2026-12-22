"""Ending a dry-run round when nothing of it is left (spec 03-03 §試標完成條件).

``RoundCompletion.complete_if_ready`` runs inside a closing action's transaction, after the
action's own write: it is only called by ``ClosingActionRunner``, which holds the task's lock.
The conditions are ``trial_conditions``, the list the overview shows. ``after_round_completed``
is called once per ended round, after the commit; #740 sends the reminder from there.
"""

import logging
import uuid
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor
from app.modules.task.closing import LockedRun
from app.modules.task.iaa_calculation import IaaTicket
from app.modules.task.repository import RunProgressRepository, TrialRoundRepository
from app.modules.task.run_progress import trial_conditions
from app.modules.task.service.iaa_schedule import IaaScheduleService
from app.modules.task.service.run_progress_reader import ReviewProgressReader, RunProgressReader
from app.modules.task.service.status_changes import StatusChange, StatusChangeWriter

__all__ = [
    "CompletedRound",
    "RoundCompletion",
    "RunStateError",
    "after_round_completed",
]

_log = logging.getLogger("app.modules.task.lifecycle")


class RunStateError(Exception):
    """The run is not what the lock says it is, or its numbers cannot be read.

    A server fault, never a refusal: the closing action rolls back with it, because a number
    nobody could read must not be taken for zero.
    """


@dataclass(frozen=True, slots=True)
class CompletedRound:
    """A dry-run round that just ended; no person, item or answer is part of it.

    Attributes:
        task_id: The task.
        cycle_id: The cycle of the round.
        round_id: The round.
        ticket: The computation to hand over after the commit.
    """

    task_id: uuid.UUID
    cycle_id: uuid.UUID
    round_id: uuid.UUID
    ticket: IaaTicket


def after_round_completed(completed: CompletedRound) -> None:
    """Log the ended round. Whatever is added here must not raise: the round already ended."""
    _log.info(
        "roundCompleted task=%s cycle=%s round=%s",
        completed.task_id,
        completed.cycle_id,
        completed.round_id,
    )


class RoundCompletion:
    """Checks the running round and ends it; writes in the caller's transaction.

    Args:
        db: The closing action's session.
        schedule: Requests the round's agreement.
        reviews: Where the review numbers come from; ``REVIEW_PROGRESS`` when omitted.
    """

    def __init__(
        self,
        db: AsyncSession,
        schedule: IaaScheduleService,
        *,
        reviews: ReviewProgressReader | None = None,
    ) -> None:
        self._schedule = schedule
        self._progress = RunProgressReader(db, reviews=reviews)
        self._runs = RunProgressRepository(db)
        self._rounds = TrialRoundRepository(db)
        self._statuses = StatusChangeWriter(db)

    async def complete_if_ready(self, locked: LockedRun) -> CompletedRound | None:
        """End the round when every condition is met; does not commit.

        Side effects:
            When it ends, writes the round's end, the task's status with one record made by
            the system, and one waiting computation that names ``locked.membership_id``.

        Args:
            locked: The dry run in progress; the action's own write must already be sent.

        Returns:
            The ended round, or ``None`` while something is left.

        Raises:
            RunStateError: The numbers cannot be read, or the run is not the running round.
            Exception: Whatever a read or a write raises, unchanged.
        """
        progress = await self._progress.read(locked.task_id, locked.run_id)
        if progress is None:
            raise RunStateError("the run in progress has no annotation work to count")
        if not all(condition.met for condition in trial_conditions(progress)):
            return None
        cycle = await self._rounds.current_cycle(locked.task_id)
        trial = None if cycle is None else cycle.latest_round
        if cycle is None or trial is None or trial.run_id != locked.run_id:
            raise RunStateError("the locked run is not the latest round of the current cycle")
        if not await self._runs.end_round(trial.id, locked.now):
            raise RunStateError("the round in progress had already ended")
        await self._statuses.move(
            locked.task_id,
            StatusChange(
                before="dry_run_in_progress",
                after="waiting_iaa_confirmation",
                reason_code="trial_round_completed",
                cycle_id=cycle.id,
            ),
            AuditActor.system(),
            locked.now,
        )
        ticket = await self._schedule.request(locked.task_id, trial.id, locked.membership_id)
        return CompletedRound(locked.task_id, cycle.id, trial.id, ticket)
