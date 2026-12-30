"""What the project leaders made of what was left to them (repository layer; final-exceptions E4).

This is the only file that may import the model, and only resolving an item, showing what became of
a unit and the card of a settled one may use it (``tests/lint/test_review_readers.py``): what a
project leader decided and why is nobody else's business (Hard Rule 6). Whoever only has to know
whether a vote was resolved takes a condition or a subquery from here, which tells nothing else.
Resolutions are added and never changed. Nothing commits: the caller owns the transaction.
"""

import uuid
from collections.abc import Collection, Sequence
from dataclasses import dataclass, field
from typing import Any, cast

from sqlalchemy import ColumnElement, CursorResult, Select, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.closing import LockedRun
from app.modules.task.models import AnnotationReviewUnit, TaskMembership
from app.modules.task.models.exceptions import AnnotationExceptionResolution
from app.modules.task.models.rulings import AnnotationArbitrationVote
from app.modules.task.work_states import ExceptionAction

__all__ = [
    "Batch",
    "ResolutionRepository",
    "ResolutionRow",
    "is_unresolved",
    "resolved_votes",
]


@dataclass(frozen=True, slots=True)
class ResolutionRow:
    """What became of one item by one confirmation.

    Attributes:
        id: The resolution, which the history names.
        vote_id: The item.
        batch_no: Which confirmation of the unit it was, from 1; the greatest holds.
        action: What was decided.
        custom_answer: The answer he wrote, in the row of the item he had opened alone.
    """

    id: uuid.UUID
    vote_id: uuid.UUID
    batch_no: int
    action: ExceptionAction
    custom_answer: dict[str, Any] | None = field(repr=False)


@dataclass(frozen=True, slots=True)
class Batch:
    """One confirmation, as it is to be added.

    Attributes:
        ids: By vote, the identifier of its resolution; the history names it before it is written.
        opened: The vote of the item he had opened; one of them.
        batch_no: Which confirmation of the unit this is.
        action: What was decided.
        reason: Why; an empty text without one.
        custom_answer: The answer he wrote; ``None`` with any other action.
        digest: What finds the same request again.
    """

    ids: dict[uuid.UUID, uuid.UUID]
    opened: uuid.UUID
    batch_no: int
    action: ExceptionAction
    reason: str = field(repr=False)
    custom_answer: dict[str, Any] | None = field(repr=False)
    digest: str = field(repr=False)


def resolved_votes(run_ids: Collection[uuid.UUID]) -> Select[uuid.UUID, uuid.UUID]:
    """Select the resolved votes of some runs with their units, for a statement that counts."""
    resolution = AnnotationExceptionResolution
    return select(resolution.vote_id, resolution.assignment_id).where(
        resolution.run_id.in_(run_ids)
    )


def is_unresolved(
    run_id: ColumnElement[uuid.UUID], vote_id: ColumnElement[uuid.UUID]
) -> ColumnElement[bool]:
    """Return the condition that nobody has resolved a vote, looked up for each of them.

    It asks the index for the first resolution of the run at or after the vote and compares the two,
    which is one row whatever the table holds (``has_no_exclusion``).

    Args:
        run_id: The run of the vote in the enclosing query.
        vote_id: The vote there.
    """
    resolution = AnnotationExceptionResolution
    first = (
        select(resolution.vote_id)
        .where(resolution.run_id == run_id, resolution.vote_id >= vote_id)
        .order_by(resolution.vote_id)
        .limit(1)
        .correlate_except(resolution)
        .scalar_subquery()
    )
    return first.is_distinct_from(vote_id)


class ResolutionRepository:
    """Adds and reads resolutions; never commits.

    Every method passes a failed statement on unchanged, as ``sqlalchemy.exc.SQLAlchemyError``.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def of_unit(self, assignment_id: uuid.UUID) -> list[ResolutionRow]:
        """Return everything the project leaders decided of a unit, the oldest first."""
        resolution = AnnotationExceptionResolution
        rows = await self._session.execute(
            select(
                resolution.id,
                resolution.vote_id,
                resolution.batch_no,
                resolution.action,
                resolution.custom_answer,
            )
            .where(resolution.assignment_id == assignment_id)
            .order_by(resolution.batch_no, resolution.vote_id)
        )
        return [
            ResolutionRow(each, vote_id, batch_no, cast(ExceptionAction, action), answer)
            for each, vote_id, batch_no, action, answer in rows
        ]

    async def was_sent(self, assignment_id: uuid.UUID, user_id: uuid.UUID, digest: str) -> bool:
        """Return whether an account has sent this very request for a unit, by any membership."""
        resolution, member = AnnotationExceptionResolution, TaskMembership
        sender = (
            select(member.user_id)
            .where(member.id == resolution.resolved_by_membership_id)
            .correlate(resolution)
            .scalar_subquery()
        )
        found = await self._session.scalar(
            select(resolution.id)
            .where(
                resolution.assignment_id == assignment_id,
                resolution.request_digest == digest,
                sender == user_id,
            )
            .limit(1)
        )
        return found is not None

    async def record(
        self, run: LockedRun, assignment_id: uuid.UUID, batch: Batch, *, settles: bool
    ) -> None:
        """Add one confirmation on a unit whose lock the caller holds.

        When it settles the unit, that is written with it. The database compares neither the run nor
        the votes with the unit, so that is done here.

        Args:
            run: The proof that the task is locked and the run is in progress. Its membership is
                who resolves.
            assignment_id: The unit.
            batch: The confirmation.
            settles: Whether nothing of the unit is left.

        Raises:
            ValueError: The answer he wrote does not come with ``custom`` alone, or the item he
                had opened is not among the votes; a fault of the caller.
            RuntimeError: A vote is not one of the unit and the run, or the unit is not as it was
                found, so nobody held the lock.
        """
        if (batch.custom_answer is not None) != (batch.action == "custom"):
            raise ValueError("an answer comes with custom and with nothing else")
        if batch.opened not in batch.ids:
            raise ValueError("the item that was opened is not among those that are resolved")
        vote, unit = AnnotationArbitrationVote, AnnotationReviewUnit
        own = await self._session.scalars(
            select(vote.id).where(
                vote.assignment_id == assignment_id,
                func.coalesce(vote.run_id, vote.run_id) == run.run_id,
                func.coalesce(vote.task_id, vote.task_id) == run.task_id,
            )
        )
        if not batch.ids.keys() <= set(own):
            raise RuntimeError("an item that is resolved is not one of the unit")
        self._session.add_all(self._rows(run, assignment_id, batch))
        await self._session.flush()
        if not settles:
            return
        moved = await self._session.execute(
            update(unit)
            .where(
                unit.assignment_id == assignment_id,
                func.coalesce(unit.run_id, unit.run_id) == run.run_id,
                unit.ruled_at.is_not(None),
                unit.settled_at.is_(None),
            )
            .values(settled_at=run.now)
            .execution_options(synchronize_session=False)
        )
        if cast("CursorResult[Any]", moved).rowcount != 1:
            raise RuntimeError("a review unit changed under its lock")

    @staticmethod
    def _rows(
        run: LockedRun, assignment_id: uuid.UUID, batch: Batch
    ) -> Sequence[AnnotationExceptionResolution]:
        return [
            AnnotationExceptionResolution(
                id=resolution_id,
                task_id=run.task_id,
                run_id=run.run_id,
                assignment_id=assignment_id,
                vote_id=vote_id,
                batch_no=batch.batch_no,
                action=batch.action,
                reason=batch.reason,
                custom_answer=batch.custom_answer if vote_id == batch.opened else None,
                request_digest=batch.digest,
                resolved_by_membership_id=run.membership_id,
                resolved_at=run.now,
            )
            for vote_id, resolution_id in batch.ids.items()
        ]
