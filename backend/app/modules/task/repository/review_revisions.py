"""The reviews that were sent (repository layer; annotation-review-submission D8).

This is the only file that may import their model, and only sending a review, showing somebody his
own one or the card of a settled unit, and working out what is in dispute may use it
(``tests/lint/test_review_readers.py``): a decision on a unit in dispute is nobody's business but
its author's and that of whoever can rule on it (Hard Rule 6). A review is
added and never changed. Nothing commits: the caller owns the transaction.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, cast

from sqlalchemy import CursorResult, ScalarSelect, case, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.closing import LockedRun
from app.modules.task.models import AnnotationReviewUnit, TaskAnnotationExclusion, TaskMembership
from app.modules.task.models.review_revisions import AnnotationReviewRevision
from app.modules.task.repository.review_units import beside_exclusions, in_state

__all__ = [
    "ReviewRevisionRepository",
    "RevisionRow",
    "RevisionValues",
    "SentRevision",
    "UnitStanding",
    "items_in_dispute",
]


@dataclass(frozen=True, slots=True)
class RevisionValues:
    """What a review leaves.

    Attributes:
        after: How many reviews of the unit were sent before this one.
        answer_version: The version of the annotation that was reviewed.
        payload: The decisions and the answers (``review_outcome.ReviewOutcome.payload``).
        dispute_count: How many items are in dispute; 0 when the unit is settled.
        settled: Whether the review settles the unit.
    """

    after: int
    answer_version: int
    payload: dict[str, Any] = field(repr=False)
    dispute_count: int
    settled: bool


@dataclass(frozen=True, slots=True)
class RevisionRow:
    """One review as it was sent.

    Attributes:
        version: Which review of the unit it is, from 1.
        decision_payload: The decisions and the answers.
    """

    version: int
    decision_payload: Mapping[str, Any] = field(repr=False)


@dataclass(frozen=True, slots=True)
class SentRevision:
    """The last review of a unit, whoever sent it.

    Attributes:
        id: The review.
        version: Which review of the unit it is, from 1.
        decision_payload: The decisions and the answers.
    """

    id: uuid.UUID
    version: int
    decision_payload: Mapping[str, Any] = field(repr=False)


@dataclass(frozen=True, slots=True)
class UnitStanding:
    """How often a unit was reviewed and when it was settled."""

    run_id: uuid.UUID
    review_version: int
    reviewed_at: datetime | None
    settled_at: datetime | None


def items_in_dispute() -> ScalarSelect[int]:
    """Return how many items the last review of a unit left in dispute, for a statement about units.

    It is the number the review was stored with, looked up by its whole key.
    """
    unit, sent = AnnotationReviewUnit, AnnotationReviewRevision
    return (
        select(sent.dispute_count)
        .where(sent.assignment_id == unit.assignment_id, sent.version == unit.review_version)
        .correlate(unit)
        .scalar_subquery()
    )


class ReviewRevisionRepository:
    """Adds and reads ``annotation_review_submission_revision``; never commits.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def record(
        self, run: LockedRun, assignment_id: uuid.UUID, values: RevisionValues
    ) -> uuid.UUID:
        """Add a review of a unit whose lock the caller holds, and move the unit on with it.

        The unit's time and, when the review settles it, the time it was settled at are written in
        one statement: nobody can see it reviewed and not yet settled.

        Args:
            run: The proof that the task is locked and the run is in progress.
            assignment_id: The unit.
            values: The review.

        Returns:
            The review.

        Raises:
            RuntimeError: The unit is not as it was found, so nobody held the lock.
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        row = AnnotationReviewRevision(
            id=uuid.uuid4(),
            assignment_id=assignment_id,
            version=values.after + 1,
            answer_version=values.answer_version,
            decision_payload=values.payload,
            dispute_count=values.dispute_count,
            submitted_at=run.now,
        )
        self._session.add(row)
        await self._session.flush()
        unit = AnnotationReviewUnit
        moved = await self._session.execute(
            update(unit)
            .where(
                unit.assignment_id == assignment_id,
                # Through a function, which no index serves: PostgreSQL might otherwise go through
                # everything that waits for the reviewer instead of taking the unit's own key.
                func.coalesce(unit.run_id, unit.run_id) == run.run_id,
                unit.reviewer_membership_id == run.membership_id,
                unit.review_version == values.after,
                unit.settled_at.is_(None),
                # A review that was ruled on is not changed; a trigger refuses it as well.
                unit.ruled_at.is_(None),
            )
            .values(
                review_version=values.after + 1,
                reviewed_at=run.now,
                settled_at=run.now if values.settled else None,
            )
            .execution_options(synchronize_session=False)
        )
        if cast("CursorResult[Any]", moved).rowcount != 1:
            raise RuntimeError("a review unit changed under its lock")
        return row.id

    async def latest_own(self, assignment_id: uuid.UUID, user_id: uuid.UUID) -> RevisionRow | None:
        """Return the last review of a unit when this account sent it, else ``None``.

        A unit that was reviewed keeps its reviewer, so whoever it belongs to sent all of its
        reviews, also under a membership that was removed since.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        sent, unit, member = AnnotationReviewRevision, AnnotationReviewUnit, TaskMembership
        row = (
            await self._session.execute(
                select(sent.version, sent.decision_payload)
                .join(unit, unit.assignment_id == sent.assignment_id)
                .join(member, member.id == unit.reviewer_membership_id)
                .where(sent.assignment_id == assignment_id, member.user_id == user_id)
                .order_by(sent.version.desc())
                .limit(1)
            )
        ).one_or_none()
        return None if row is None else RevisionRow(*row)

    async def latest(self, assignment_id: uuid.UUID) -> SentRevision:
        """Return the last review of a unit that was reviewed, whoever sent it.

        Only what is in dispute may be made of it, and only for whoever may know that.

        Raises:
            sqlalchemy.exc.NoResultFound: Nobody has reviewed the unit.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        sent = AnnotationReviewRevision
        row = await self._session.execute(
            select(sent.id, sent.version, sent.decision_payload)
            .where(sent.assignment_id == assignment_id)
            .order_by(sent.version.desc())
            .limit(1)
        )
        return SentRevision(*row.one())

    async def latest_of(
        self, assignment_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, SentRevision]:
        """Return the last review of each of some units, as ``latest`` does for one.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        sent, unit = AnnotationReviewRevision, AnnotationReviewUnit
        last = select(unit.review_version).where(unit.assignment_id == sent.assignment_id)
        rows = await self._session.execute(
            select(sent.assignment_id, sent.id, sent.version, sent.decision_payload).where(
                sent.assignment_id.in_(assignment_ids),
                sent.version == last.correlate(sent).scalar_subquery(),
            )
        )
        return {assignment_id: SentRevision(*rest) for assignment_id, *rest in rows}

    async def items_to_rule_on(self, run_ids: Collection[uuid.UUID]) -> int:
        """Return how many items are in dispute in the units of some runs nobody has ruled on.

        It is the number each last review was stored with. Excluded units do not count. The number
        is looked up for each unit by the whole key of its last review, and the exclusions are gone
        through once (``beside_exclusions``).

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        unit = AnnotationReviewUnit
        if not run_ids:
            return 0
        waiting = (
            select(unit.assignment_id, items_in_dispute().label("items"))
            .where(unit.run_id.in_(run_ids), in_state("disputed"), unit.ruled_at.is_(None))
            .subquery("units")
        )
        counted = case((TaskAnnotationExclusion.id.is_(None), waiting.c["items"]))
        found = await self._session.scalar(
            select(func.sum(counted)).select_from(
                beside_exclusions(waiting, waiting.c.assignment_id)
            )
        )
        return found or 0

    async def standing(self, assignment_id: uuid.UUID) -> UnitStanding:
        """Return how a unit was reviewed; it is there.

        Raises:
            sqlalchemy.exc.NoResultFound: There is no such unit.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        unit = AnnotationReviewUnit
        row = await self._session.execute(
            select(unit.run_id, unit.review_version, unit.reviewed_at, unit.settled_at).where(
                unit.assignment_id == assignment_id
            )
        )
        return UnitStanding(*row.one())
