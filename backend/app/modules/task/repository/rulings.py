"""The rulings on units in dispute and the answers they end with (repository layer; #1350).

This is the only file that may import their models, and only ruling on a unit, showing what became
of one, the card of a settled unit and the project leader's list of what is left may use it
(``tests/lint/test_review_readers.py``): what somebody ruled and why is nobody else's business (Hard
Rule 6). How many items were left to the project leader is a number, which ``RulingCounts`` gives to
the progress of a run and of a task.
Votes and final answers are added and never changed. Nothing commits: the caller owns the
transaction.
"""

import hashlib
import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, cast

from sqlalchemy import CursorResult, case, func, literal_column, select, union_all, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import constant
from app.modules.task.closing import LockedRun
from app.modules.task.models import AnnotationReviewUnit, TaskAnnotationExclusion
from app.modules.task.models.rulings import AnnotationArbitrationVote, AnnotationFinalAnswer
from app.modules.task.repository.resolutions import resolved_votes
from app.modules.task.repository.review_units import beside_exclusions
from app.modules.task.work_states import ArbitrationChoice, RuledAs

__all__ = ["RulingCounts", "RulingRepository", "VoteNote", "VoteRow", "VoteValues"]


@dataclass(frozen=True, slots=True)
class VoteValues:
    """The ruling on one item, as it is to be added.

    Attributes:
        id: The vote; the history names it before it is written.
        output_key: The item's output type.
        item_key: Which item of it; it holds text of the answer.
        choice: Whose side was taken.
        reason: Why; an empty text without one.
    """

    id: uuid.UUID
    output_key: str
    item_key: str = field(repr=False)
    choice: ArbitrationChoice
    reason: str = field(repr=False)


@dataclass(frozen=True, slots=True)
class VoteRow:
    """The ruling on one item as it was sent.

    Attributes:
        id: The vote, which the history names.
        output_key: The item's output type.
        item_key: Which item of it.
        choice: Whose side was taken.
        reason: Why. Whoever sent it is compared with it, and a project leader reads it of what
            was left to him; nobody else is told.
        ruled_as: As what somebody ruled; the same for every item of a unit.
    """

    id: uuid.UUID
    output_key: str
    item_key: str = field(repr=False)
    choice: ArbitrationChoice
    reason: str = field(repr=False)
    ruled_as: RuledAs


@dataclass(frozen=True, slots=True)
class VoteNote:
    """What stands beside the choice on an item.

    Attributes:
        reason: Why; an empty text without one.
        ruled_as: As what somebody ruled.
        ruled_at: When.
    """

    reason: str = field(repr=False)
    ruled_as: RuledAs
    ruled_at: datetime


def _digest(item_key: str) -> str:
    return hashlib.sha256(item_key.encode()).hexdigest()


class RulingRepository:
    """Adds and reads votes and final answers; never commits.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def record(
        self,
        run: LockedRun,
        assignment_id: uuid.UUID,
        *,
        review_id: uuid.UUID,
        review_version: int,
        votes: Sequence[VoteValues],
        ruled_as: RuledAs,
        settled: bool,
    ) -> None:
        """Add the votes on a unit whose lock the caller holds, and write on it that it was ruled.

        When the ruling settles the unit, that is written in the same statement: nobody can see it
        ruled on without anything left and not yet settled.

        Args:
            run: The proof that the task is locked and the run is in progress. Its membership is
                who ruled.
            assignment_id: The unit.
            review_id: The review that was ruled on.
            review_version: Which review of the unit that is; it has to be the last.
            votes: One per item in dispute, in the order of the items.
            ruled_as: As what he ruled, as it is while the task is locked.
            settled: Whether nothing is left to the project leader.

        Raises:
            RuntimeError: The unit is not as it was found, so nobody held the lock.
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        self._session.add_all(
            AnnotationArbitrationVote(
                id=vote.id,
                task_id=run.task_id,
                run_id=run.run_id,
                assignment_id=assignment_id,
                review_revision_id=review_id,
                item_no=number,
                output_key=vote.output_key,
                item_key=vote.item_key,
                item_digest=_digest(vote.item_key),
                choice=vote.choice,
                reason=vote.reason,
                ruled_by_membership_id=run.membership_id,
                ruled_at=run.now,
                ruled_as=ruled_as,
            )
            for number, vote in enumerate(votes, start=1)
        )
        await self._session.flush()
        unit = AnnotationReviewUnit
        moved = await self._session.execute(
            update(unit)
            .where(
                unit.assignment_id == assignment_id,
                # Through a function, which no index serves, so that PostgreSQL takes the unit's
                # own key (see ``ReviewRevisionRepository.record``).
                func.coalesce(unit.run_id, unit.run_id) == run.run_id,
                unit.review_version == review_version,
                unit.ruled_at.is_(None),
                unit.settled_at.is_(None),
            )
            .values(
                ruled_at=run.now,
                ruled_by_membership_id=run.membership_id,
                settled_at=run.now if settled else None,
            )
            .execution_options(synchronize_session=False)
        )
        if cast("CursorResult[Any]", moved).rowcount != 1:
            raise RuntimeError("a review unit changed under its lock")

    async def settle(
        self, run: LockedRun, assignment_id: uuid.UUID, payload: dict[str, Any]
    ) -> None:
        """Keep the final answer of a unit the caller has just settled.

        Args:
            run: The proof that the task is locked and the run is in progress.
            assignment_id: The unit.
            payload: The answer (``final_answer.FinalAnswer.payload``).

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        self._session.add(
            AnnotationFinalAnswer(assignment_id=assignment_id, payload=payload, settled_at=run.now)
        )
        await self._session.flush()

    async def votes(self, assignment_id: uuid.UUID) -> list[VoteRow]:
        """Return the ruling on a unit in the order of its items; none before there is one.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        vote = AnnotationArbitrationVote
        rows = await self._session.execute(
            select(
                vote.id,
                vote.output_key,
                vote.item_key,
                vote.choice,
                vote.reason,
                vote.ruled_as,
            )
            .where(vote.assignment_id == assignment_id)
            .order_by(vote.item_no)
        )
        return [
            VoteRow(
                vote_id, key, item, cast(ArbitrationChoice, choice), reason, cast(RuledAs, ruled_as)
            )
            for vote_id, key, item, choice, reason, ruled_as in rows
        ]

    async def notes(self, vote_ids: Collection[uuid.UUID]) -> dict[uuid.UUID, VoteNote]:
        """Return the reason, the part and the time of some votes, at most a page of them.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        vote = AnnotationArbitrationVote
        if not vote_ids:
            return {}
        rows = await self._session.execute(
            select(vote.id, vote.reason, vote.ruled_as, vote.ruled_at).where(vote.id.in_(vote_ids))
        )
        return {
            vote_id: VoteNote(reason, cast(RuledAs, ruled_as), ruled_at)
            for vote_id, reason, ruled_as, ruled_at in rows
        }

    async def final_answers(
        self, assignment_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, Mapping[str, Any]]:
        """Return the final answer of each unit that a ruling settled; the others are left out.

        Theirs is the answer of the last review. It is in the form of
        ``final_answer.FinalAnswer.payload``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        final = AnnotationFinalAnswer
        rows = await self._session.execute(
            select(final.assignment_id, final.payload).where(
                final.assignment_id.in_(assignment_ids)
            )
        )
        return {assignment_id: payload for assignment_id, payload in rows}


class RulingCounts:
    """Counts votes and gives nothing else of them, for whoever may not read a ruling.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def open_exceptions(self, run_ids: Collection[uuid.UUID]) -> int:
        """Return how many items of some runs are left to the project leader.

        One that was resolved does not count, nor does an excluded unit. The votes and the
        resolutions are put one below the other and grouped by the vote, so each is gone through
        once. Joining them would not do: SQLite has no index of what a subquery gives and would go
        through all resolutions for every vote. The exclusions, which have one, stand beside it in a
        full join (``beside_exclusions``).

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        vote = AnnotationArbitrationVote
        if not run_ids:
            return 0
        votes = select(vote.id.label("vote_id"), vote.assignment_id).where(
            vote.run_id.in_(run_ids), vote.choice == constant("neither")
        )
        every = union_all(
            votes.add_columns(literal_column("0").label("is_resolved")),
            resolved_votes(run_ids).add_columns(literal_column("1")),
        ).subquery("every")
        left = (
            select(every.c.assignment_id)
            .group_by(every.c.vote_id, every.c.assignment_id)
            .having(func.max(every.c.is_resolved) == literal_column("0"))
            .subquery("open")
        )
        counted = case((TaskAnnotationExclusion.id.is_(None), left.c.assignment_id))
        found = await self._session.scalar(
            select(func.count(counted)).select_from(beside_exclusions(left, left.c.assignment_id))
        )
        return found or 0
