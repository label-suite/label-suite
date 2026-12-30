"""Which review units of a run are one reviewer's (repository layer; annotation-review-unit).

``_parts`` is the only place that says it, and the page, a position, the counts and the number per
item all go by it, so that they never disagree; the reviewer's list goes by it too, and so does
its search with ``within_share``.
A reviewer has the units

1. assigned to him now,
2. his account sent a review of, also under a membership that was removed,
3. in dispute, when he is an arbiter who is no party to it, ruled on or not,
4. his account ruled on, also under a membership that was removed.

Who may rule and who did is said by ``arbitration_rules`` alone.

No unit is in two parts, so they are put together with ``UNION ALL``. Each is a statement of its
own that names the run and the reviewers, which are the first columns of the index: put into one
condition with ``OR``, a database would go through the whole run. What is excluded is in none.

What he can act on is less: ``_actionable`` and ``_owed`` are the only place that says it, and how
much is left and where to go on are two results of it, so one is none exactly when the other is 0.
What waits for his review comes before what he can rule on, wherever either stands in the list. The
two are asked one after the other: in one condition a database would go through the whole run.

None of this reads an answer or a review.
"""

import uuid
from collections.abc import Collection
from dataclasses import dataclass

from sqlalchemy import (
    ColumnElement,
    CompoundSelect,
    ScalarSelect,
    Select,
    and_,
    case,
    false,
    func,
    not_,
    or_,
    select,
    true,
    union_all,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskMembership,
)
from app.modules.task.repository.arbitration_rules import (
    can_read_dispute,
    can_rule,
    ruled_by,
)
from app.modules.task.repository.review_units import (
    LIST_POSITION,
    SLOT_NO,
    ReviewUnitRow,
    ReviewUnitState,
    in_state,
    not_excluded,
    review_units,
)
from app.modules.task.repository.review_viewers import own_open_slots
from app.modules.task.review_branch import ReviewViewer

__all__ = ["Remaining", "ReviewerShareRepository", "ShareCounts", "share_of", "within_share"]


@dataclass(frozen=True, slots=True)
class ShareCounts:
    """How many units a reviewer has in a run, and of how many he sent a review."""

    units: int
    submitted: int


@dataclass(frozen=True, slots=True)
class Remaining:
    """What a reviewer can still review or rule on in a run.

    Attributes:
        count: How many units.
        has_blocked: Whether there are others he has to annotate himself first.
    """

    count: int
    has_blocked: bool


def _owed(viewer: ReviewViewer, run_id: uuid.UUID) -> ScalarSelect[int]:
    """Return how many slots of the unit's item the reviewer still has to annotate himself.

    Counted for each unit. ``NOT EXISTS`` says the same, but PostgreSQL makes a join of it, and one
    that goes through the whole run per unit while its statistics do not know the run.
    """
    unit = AnnotationReviewUnit
    return (
        own_open_slots(run_id, viewer.user_id)
        .where(TaskAnnotationAssignment.dataset_item_id == unit.dataset_item_id)
        .with_only_columns(func.count())
        .correlate(unit)
        .scalar_subquery()
    )


def _waiting(viewer: ReviewViewer, run_id: uuid.UUID) -> ColumnElement[bool]:
    """Return the condition that a unit of the run waits for this reviewer.

    It is his present membership's and nobody sent a review of it. Off the roster he can review
    nothing.
    """
    unit = AnnotationReviewUnit
    return and_(
        unit.run_id == run_id,
        unit.reviewer_membership_id == viewer.membership_id,
        unit.review_version == 0,
        not_excluded(),
        true() if viewer.on_roster else false(),
    )


def _of_others(viewer: ReviewViewer) -> ColumnElement[bool]:
    """Return the condition that somebody else's review of a unit was sent.

    It says no more than that he is no party to a dispute, but it leads into the index.
    """
    unit, member = AnnotationReviewUnit, TaskMembership
    own_task = select(member.task_id).where(member.id == viewer.membership_id).scalar_subquery()
    others = select(member.id).where(
        member.task_id == own_task,
        member.task_role == "reviewer",
        member.id.not_in(viewer.membership_ids),
    )
    return and_(unit.reviewer_membership_id.in_(others), unit.review_version > 0)


def _to_rule(viewer: ReviewViewer, run_id: uuid.UUID) -> ColumnElement[bool]:
    """Return the condition that this reviewer can rule on a unit of the run now."""
    in_run = AnnotationReviewUnit.run_id == run_id
    return and_(in_run, _of_others(viewer), can_rule(viewer), not_excluded())


def _actionable(viewer: ReviewViewer, run_id: uuid.UUID) -> list[ColumnElement[bool]]:
    """Return what a reviewer can act on in the run, the first to go to first; none has both."""
    found = [_waiting(viewer, run_id)]
    if viewer.can_arbitrate:
        found.append(_to_rule(viewer, run_id))
    return found


def _parts(viewer: ReviewViewer) -> list[ColumnElement[bool]]:
    """Return the condition of each part of a reviewer's units; no unit meets two of them."""
    unit = AnnotationReviewUnit
    reviewed = unit.review_version > 0
    parts = [unit.reviewer_membership_id == viewer.membership_id]
    former = viewer.membership_ids - {viewer.membership_id}
    if former:
        parts.append(and_(unit.reviewer_membership_id.in_(former), reviewed))
    if viewer.can_arbitrate:
        parts.append(and_(_of_others(viewer), can_read_dispute(viewer)))
    parts.append(
        and_(
            ruled_by(viewer),
            unit.reviewer_membership_id.not_in(viewer.membership_ids),
            not_(can_read_dispute(viewer)),
        )
    )
    return [and_(part, not_excluded()) for part in parts]


def share_of[*Columns](viewer: ReviewViewer, units: Select[*Columns]) -> CompoundSelect[*Columns]:
    """Return those of some units that are the reviewer's, in no order.

    Args:
        viewer: The reviewer.
        units: A statement about ``AnnotationReviewUnit`` that names the run.
    """
    return union_all(*(units.order_by(None).where(part) for part in _parts(viewer)))


def within_share[*Columns](viewer: ReviewViewer, units: Select[*Columns]) -> Select[*Columns]:
    """Return those of some units that are the reviewer's, in the order of the run's list.

    Args:
        viewer: The reviewer.
        units: A statement about ``AnnotationReviewUnit`` that names the run and selects
            ``LIST_POSITION`` and ``SLOT_NO``.
    """
    parts = [units.where(part) for part in _parts(viewer)]
    if len(parts) == 1:
        return parts[0].order_by(None).order_by(LIST_POSITION, SLOT_NO)
    share = share_of(viewer, units).subquery("units")
    return select(share).order_by(share.c[LIST_POSITION.name], share.c[SLOT_NO.name])


class ReviewerShareRepository:
    """Reads the units of one reviewer in a run; never commits.

    Every method passes a failed read on unchanged, as ``sqlalchemy.exc.SQLAlchemyError``.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def page(
        self,
        viewer: ReviewViewer,
        task_id: uuid.UUID,
        run_id: uuid.UUID,
        limit: int,
        offset: int,
        state: ReviewUnitState | None = None,
    ) -> list[ReviewUnitRow]:
        """Return one page of the reviewer's units in list order, the units of an item together.

        Args:
            viewer: The reviewer.
            task_id: The task.
            run_id: The run.
            limit: The page size.
            offset: How many units to skip; past the end the page is empty.
            state: Only the units in this state, or ``None`` for all of them.
        """
        units = review_units(task_id, run_id)
        if state is not None:
            units = units.where(in_state(state))
        share = within_share(viewer, units)
        rows = await self._session.execute(share.limit(limit).offset(offset))
        return [ReviewUnitRow(*row) for row in rows]

    async def position_of(
        self, viewer: ReviewViewer, run_id: uuid.UUID, assignment_id: uuid.UUID
    ) -> int | None:
        """Return a unit's place among the reviewer's, from 1; ``None`` when it is not his.

        The units before it are counted, because no place is stored.
        """
        unit = AnnotationReviewUnit
        places = select(LIST_POSITION, SLOT_NO).where(unit.run_id == run_id)
        parts = [places.where(part) for part in _parts(viewer)]
        this = [part.where(unit.assignment_id == assignment_id) for part in parts]
        found = (await self._session.execute(union_all(*this))).one_or_none()
        if found is None:
            return None
        units = union_all(*parts).subquery("units")
        position, slot_no = units.c[LIST_POSITION.name], units.c[SLOT_NO.name]
        before = or_(position < found[0], and_(position == found[0], slot_no <= found[1]))
        return await self._session.scalar(select(func.count()).select_from(units).where(before))

    async def first_open(
        self,
        viewer: ReviewViewer,
        task_id: uuid.UUID,
        run_id: uuid.UUID,
        item_id: uuid.UUID | None,
    ) -> uuid.UUID | None:
        """Return the reviewer's first unit whose item he does not have to annotate first.

        Args:
            viewer: The reviewer.
            task_id: The task.
            run_id: The run.
            item_id: Only the units of this item, or ``None`` for all of them.

        Returns:
            The unit, or ``None`` without one.
        """
        unit = AnnotationReviewUnit
        units = review_units(task_id, run_id).where(_owed(viewer, run_id) == 0)
        if item_id is not None:
            units = units.where(unit.dataset_item_id == item_id)
        share = within_share(viewer, units)
        row = (await self._session.execute(share.limit(1))).one_or_none()
        return None if row is None else ReviewUnitRow(*row).assignment_id

    async def remaining(self, viewer: ReviewViewer, run_id: uuid.UUID) -> Remaining:
        """Return how many units of the run the reviewer can still review or rule on."""
        is_blocked = case((_owed(viewer, run_id) > 0, 1), else_=0)
        counted = select(func.count(), func.coalesce(func.sum(is_blocked), 0))
        units = blocked = 0
        for part in _actionable(viewer, run_id):
            found = await self._session.execute(
                counted.select_from(AnnotationReviewUnit).where(part)
            )
            of_part, blocked_of_it = found.one()
            units += of_part
            blocked += blocked_of_it
        return Remaining(units - blocked, has_blocked=blocked > 0)

    async def next_actionable(
        self, viewer: ReviewViewer, task_id: uuid.UUID, run_id: uuid.UUID
    ) -> ReviewUnitRow | None:
        """Return the first unit in list order he can still review, ``None`` without one.

        Only without any it is the first one he can rule on. It is looked for from the start of the
        list and not from the unit he comes from.
        """
        units = review_units(task_id, run_id).where(_owed(viewer, run_id) == 0)
        for part in _actionable(viewer, run_id):
            row = (await self._session.execute(units.where(part).limit(1))).one_or_none()
            if row is not None:
                return ReviewUnitRow(*row)
        return None

    async def of_item(
        self, viewer: ReviewViewer, task_id: uuid.UUID, run_id: uuid.UUID, item_id: uuid.UUID
    ) -> list[ReviewUnitRow]:
        """Return the reviewer's units of one item, by slot."""
        units = review_units(task_id, run_id).where(AnnotationReviewUnit.dataset_item_id == item_id)
        rows = await self._session.execute(within_share(viewer, units))
        return [ReviewUnitRow(*row) for row in rows]

    async def count(
        self, viewer: ReviewViewer, run_id: uuid.UUID, state: ReviewUnitState | None
    ) -> int:
        """Return how many units the reviewer has in one state, or in all of them."""
        counted = select(func.count().label("units")).where(AnnotationReviewUnit.run_id == run_id)
        if state is not None:
            counted = counted.where(in_state(state))
        found = await self._session.scalars(share_of(viewer, counted))
        return sum(found)

    async def counts(self, viewer: ReviewViewer, run_id: uuid.UUID) -> ShareCounts:
        """Return how many units the reviewer has and of how many his account sent a review."""
        unit = AnnotationReviewUnit
        by_him = and_(
            unit.review_version > 0, unit.reviewer_membership_id.in_(viewer.membership_ids)
        )
        counted = select(func.count().label("units"), func.count(case((by_him, 1))).label("done"))
        parts = [counted.where(unit.run_id == run_id, part) for part in _parts(viewer)]
        rows = (await self._session.execute(union_all(*parts))).all()
        return ShareCounts(sum(row.units for row in rows), sum(row.done for row in rows))

    async def units_per_item(
        self, viewer: ReviewViewer, run_id: uuid.UUID, item_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, int]:
        """Return how many units the reviewer has of each item; an item without one is left out."""
        unit = AnnotationReviewUnit
        counted = (
            select(unit.dataset_item_id, func.count().label("units"))
            .where(unit.run_id == run_id, unit.dataset_item_id.in_(item_ids))
            .group_by(unit.dataset_item_id)
        )
        rows = await self._session.execute(
            union_all(*(counted.where(part) for part in _parts(viewer)))
        )
        found: dict[uuid.UUID, int] = {}
        for item_id, units in rows:
            found[item_id] = found.get(item_id, 0) + units
        return found
