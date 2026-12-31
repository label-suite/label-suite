"""The units a project leader can rule on (repository layer; leader-rulings L2, L3).

``arbitration_rules.open_to_leader`` says which those are; what is here adds the run and that the
slot was not excluded. The list, its numbers and a single unit all ask with ``_open``. Only how many
items a unit has in dispute is read of a review, and nothing is written.
"""

import uuid
from collections.abc import Collection
from dataclasses import dataclass

from sqlalchemy import ColumnElement, ScalarSelect, and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationReviewRevision,
    AnnotationReviewUnit,
    TaskAnnotationExclusion,
    TaskMembership,
)
from app.modules.task.repository.arbitration_rules import Arbiters, open_to_leader
from app.modules.task.repository.review_units import (
    AUTHOR,
    LIST_POSITION,
    SLOT_NO,
    beside_exclusions,
    in_state,
    not_excluded,
)

__all__ = ["LeaderRulingRepository", "OpenTotals", "OpenUnit", "RulingStanding"]


@dataclass(frozen=True, slots=True)
class OpenUnit:
    """A unit that waits for a project leader's ruling, as the list shows it.

    Attributes:
        assignment_id: The unit.
        dataset_item_id: The item of the dataset.
        list_position: Where that stands in the run's list, from 1.
        annotator_membership_id: Who submitted the annotation.
        reviewer_membership_id: Who sent the last review.
        item_count: How many items that review left in dispute.
    """

    assignment_id: uuid.UUID
    dataset_item_id: uuid.UUID
    list_position: int
    annotator_membership_id: uuid.UUID
    reviewer_membership_id: uuid.UUID
    item_count: int


@dataclass(frozen=True, slots=True)
class OpenTotals:
    """How many units wait for a project leader's ruling, and how many items in all of them."""

    units: int
    items: int


@dataclass(frozen=True, slots=True)
class RulingStanding:
    """What keeps a project leader from ruling on a unit, whoever the arbiters are.

    Attributes:
        in_dispute: Whether it is in dispute.
        ruled: Whether somebody ruled on it.
        ruled_by_him: Whether his account did, as a project leader.
        review_version: How many reviews of the unit were sent.
    """

    in_dispute: bool
    ruled: bool
    ruled_by_him: bool
    review_version: int


def _item_count() -> ScalarSelect[int]:
    """Return how many items the last review of a unit left in dispute, by its whole key."""
    unit, sent = AnnotationReviewUnit, AnnotationReviewRevision
    return (
        select(sent.dispute_count)
        .where(sent.assignment_id == unit.assignment_id, sent.version == unit.review_version)
        .correlate(unit)
        .scalar_subquery()
    )


def _open(run_id: uuid.UUID, arbiters: Arbiters) -> tuple[ColumnElement[bool], ...]:
    return AnnotationReviewUnit.run_id == run_id, open_to_leader(arbiters)


class LeaderRulingRepository:
    """Reads what a project leader can rule on.

    Every method passes a failed statement on unchanged, as ``sqlalchemy.exc.SQLAlchemyError``.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def page(
        self, run_id: uuid.UUID, arbiters: Arbiters, limit: int, offset: int
    ) -> list[OpenUnit]:
        """Return one page of the units, by item of the dataset and slot; past the end it is empty.

        Args:
            run_id: The run.
            arbiters: The task's arbiters as they are now.
            limit: The page size.
            offset: How many of them to skip.

        Raises:
            RuntimeError: Nobody reviewed a unit in dispute; corrupt data.
        """
        unit = AnnotationReviewUnit
        rows = await self._session.execute(
            select(
                unit.assignment_id,
                unit.dataset_item_id,
                LIST_POSITION,
                AUTHOR,
                unit.reviewer_membership_id,
                _item_count(),
            )
            .where(*_open(run_id, arbiters), not_excluded())
            .order_by(LIST_POSITION, SLOT_NO)
            .limit(limit)
            .offset(offset)
        )
        found = []
        for unit_id, item_id, position, annotator, reviewer, item_count in rows:
            if reviewer is None:
                raise RuntimeError("a unit in dispute has no reviewer")
            found.append(OpenUnit(unit_id, item_id, position, annotator, reviewer, item_count))
        return found

    async def totals(self, run_id: uuid.UUID, arbiters: Arbiters) -> OpenTotals:
        """Return how many units and items there are, with one statement.

        It goes through the exclusions once, as every number of a whole run.
        """
        waiting = (
            select(AnnotationReviewUnit.assignment_id, _item_count().label("item_count"))
            .where(*_open(run_id, arbiters))
            .subquery("units")
        )
        counts = TaskAnnotationExclusion.id.is_(None)
        units, items = (
            await self._session.execute(
                select(
                    func.count(case((counts, waiting.c.assignment_id))),
                    func.sum(case((counts, waiting.c.item_count))),
                ).select_from(beside_exclusions(waiting, waiting.c.assignment_id))
            )
        ).one()
        return OpenTotals(units, items or 0)

    async def standing(self, assignment_id: uuid.UUID, user_id: uuid.UUID) -> RulingStanding | None:
        """Return how a unit stands to an account, ``None`` before its slot was submitted.

        Args:
            assignment_id: The unit.
            user_id: The account; it may have left the task and joined it again since it ruled.
        """
        unit, ruler = AnnotationReviewUnit, TaskMembership
        his = and_(ruler.user_id == user_id, ruler.task_role == "project_leader")
        row = (
            await self._session.execute(
                select(
                    in_state("disputed"),
                    unit.ruled_at.is_not(None),
                    case((his, 1), else_=0),
                    unit.review_version,
                )
                .select_from(unit)
                .outerjoin(ruler, ruler.id == unit.ruled_by_membership_id)
                .where(unit.assignment_id == assignment_id)
            )
        ).one_or_none()
        if row is None:
            return None
        return RulingStanding(bool(row[0]), bool(row[1]), bool(row[2]), row[3])

    async def open_among(
        self, run_id: uuid.UUID, arbiters: Arbiters, assignment_ids: Collection[uuid.UUID]
    ) -> frozenset[uuid.UUID]:
        """Return which of some units of the run a project leader can rule on now.

        Args:
            run_id: The run.
            arbiters: The task's arbiters as they are now.
            assignment_ids: The units; found by their keys, whatever the run holds.
        """
        unit = AnnotationReviewUnit
        if not assignment_ids:
            return frozenset()
        found = await self._session.scalars(
            select(unit.assignment_id).where(
                unit.assignment_id.in_(assignment_ids),
                # Through a function, which no index serves: the units are found by their keys.
                func.coalesce(unit.run_id, unit.run_id) == run_id,
                open_to_leader(arbiters),
                not_excluded(),
            )
        )
        return frozenset(found)
