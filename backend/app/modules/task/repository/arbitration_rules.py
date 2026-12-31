"""Who may rule on a unit in dispute, who did, and who may see what came of it.

Repository layer; spec 04-01 §每列的動作：編輯或仲裁, Q49, Q69, Q70; annotation-arbitration D1.

This is the only place that says it. The left column, the list with its actions, what opens, where
a reviewer goes on and the ruling itself all ask here, so nobody is shown a way he cannot go. Each
function is a condition on a row of ``AnnotationReviewUnit``.

It goes by the account and not by the membership: whoever reviewed or annotated the unit stays a
party to it when he leaves and joins again. That somebody still has to annotate the item himself is
no part of it; ``ReviewViewerReader`` asks for that before anything of the unit.

``open_to_leader`` is the other side of the same rule (spec 03-03 §負責人裁定; leader-rulings D2): a
project leader rules on exactly the units no arbiter who can be used may rule on.
"""

import uuid
from collections.abc import Collection
from dataclasses import dataclass

from sqlalchemy import ColumnElement, and_, false, func, not_, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationReviewUnit
from app.modules.task.repository.review_units import AUTHOR, in_state, not_excluded
from app.modules.task.review_branch import DisputeStanding, ReviewViewer
from app.modules.task.work_states import RuledAs

__all__ = [
    "MOST_PARTIES",
    "Arbiters",
    "RulingFacts",
    "can_read_dispute",
    "can_rule",
    "dispute_standings",
    "had_part",
    "history_standings",
    "not_a_party",
    "open_among",
    "open_to_leader",
    "ruled_by",
    "ruling_facts",
]


MOST_PARTIES = 2
"""How many accounts can be a party to one unit: who annotated it and who reviewed it."""


def _is_arbiter(viewer: ReviewViewer) -> ColumnElement[bool]:
    return true() if viewer.on_roster and viewer.can_arbitrate else false()


def _reviewed_by(viewer: ReviewViewer) -> ColumnElement[bool]:
    """Return the condition that his account sent a review of the unit."""
    unit = AnnotationReviewUnit
    # A unit nobody has has no reviewer, and what is compared with that is neither true nor false.
    his = and_(
        unit.reviewer_membership_id.is_not(None),
        unit.reviewer_membership_id.in_(viewer.membership_ids),
    )
    return and_(unit.review_version > 0, his)


def _annotated_by(viewer: ReviewViewer) -> ColumnElement[bool]:
    """Return the condition that his account annotated the unit, whoever holds the slot now."""
    if not viewer.annotator_membership_ids:
        return false()
    return AUTHOR.in_(viewer.annotator_membership_ids)


def _was_ruled() -> ColumnElement[bool]:
    return AnnotationReviewUnit.ruled_at.is_not(None)


def not_a_party(viewer: ReviewViewer) -> ColumnElement[bool]:
    """Return the condition that he is an arbiter who neither reviewed nor annotated the unit."""
    return and_(_is_arbiter(viewer), not_(_reviewed_by(viewer)), not_(_annotated_by(viewer)))


def can_read_dispute(viewer: ReviewViewer) -> ColumnElement[bool]:
    """Return the condition that the unit is in dispute and he is an arbiter who is no party."""
    return and_(in_state("disputed"), not_a_party(viewer))


def can_rule(viewer: ReviewViewer) -> ColumnElement[bool]:
    """Return the condition that he can rule on the unit now: nobody has."""
    return and_(can_read_dispute(viewer), not_(_was_ruled()))


def ruled_by(viewer: ReviewViewer) -> ColumnElement[bool]:
    """Return the condition that his account ruled on the unit, under any membership."""
    ruler = AnnotationReviewUnit.ruled_by_membership_id
    # The first half says nothing more, but it is the condition of the index on the column.
    return and_(ruler.is_not(None), ruler.in_(viewer.membership_ids))


@dataclass(frozen=True, slots=True)
class Arbiters:
    """The arbiters of a task who can be used now, each account once.

    Attributes:
        count: How many there are.
        viewers: Each of them; left out when there are more than ``MOST_PARTIES``, because then
            it does not matter who they are.
    """

    count: int
    viewers: tuple[ReviewViewer, ...]

    @property
    def leader_rules_as(self) -> RuledAs | None:
        """As what a project leader rules on a unit that is open to him; ``None`` if none can be."""
        if not self.count:
            return "leader_no_arbiter"
        return "leader_arbiters_involved" if self.count <= MOST_PARTIES else None


def open_to_leader(arbiters: Arbiters) -> ColumnElement[bool]:
    """Return the condition that a project leader can rule on the unit now.

    Nobody has, and every arbiter who can be used is a party to it. Who annotated a unit is looked
    up for each unit in dispute, so the condition does not grow with the roster.
    """
    if arbiters.leader_rules_as is None:
        return false()
    parties = (or_(_reviewed_by(each), _annotated_by(each)) for each in arbiters.viewers)
    return and_(in_state("disputed"), not_(_was_ruled()), *parties)


@dataclass(frozen=True, slots=True)
class RulingFacts:
    """What keeps a reviewer from ruling on a unit, whatever its state is.

    Attributes:
        is_party: Whether he is no arbiter, or reviewed or annotated the unit himself.
        ruled_by_him: Whether his account ruled on it.
        review_version: How many reviews of the unit were sent.
    """

    is_party: bool
    ruled_by_him: bool
    review_version: int


async def ruling_facts(
    session: AsyncSession, viewer: ReviewViewer, assignment_id: uuid.UUID
) -> RulingFacts:
    """Return what keeps the reviewer from ruling on a unit; it is there.

    Raises:
        sqlalchemy.exc.NoResultFound: There is no such unit.
        sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
    """
    unit = AnnotationReviewUnit
    row = await session.execute(
        select(not_(not_a_party(viewer)), ruled_by(viewer), unit.review_version).where(
            unit.assignment_id == assignment_id
        )
    )
    is_party, by_him, version = row.one()
    return RulingFacts(bool(is_party), bool(by_him), version)


async def had_part(session: AsyncSession, viewer: ReviewViewer, assignment_id: uuid.UUID) -> bool:
    """Return whether his account sent a review of a unit or ruled on it.

    He knows what only the reviewer's answer had. Anybody else is not told what nobody took.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
    """
    found = await session.scalar(
        select(or_(_reviewed_by(viewer), ruled_by(viewer))).where(
            AnnotationReviewUnit.assignment_id == assignment_id
        )
    )
    return bool(found)


async def history_standings(
    session: AsyncSession, viewer: ReviewViewer, assignment_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, tuple[bool, bool]]:
    """Return what the history has to know of an arbiter and some units, with one statement.

    Args:
        session: The caller's async session; it only reads.
        viewer: The reviewer.
        assignment_ids: The slots, at most those of the items on a page.

    Returns:
        For each unit whether he reads it as an arbiter while it is in dispute, and whether he
        ruled on it and it is settled. While it is not, only the first lets him read it.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
    """
    unit = AnnotationReviewUnit
    rows = await session.execute(
        select(
            unit.assignment_id,
            can_read_dispute(viewer),
            and_(in_state("finalized"), ruled_by(viewer)),
        ).where(unit.assignment_id.in_(assignment_ids))
    )
    return {unit_id: (bool(reads), bool(ruled)) for unit_id, reads, ruled in rows}


async def dispute_standings(
    session: AsyncSession, viewer: ReviewViewer, assignment_ids: Collection[uuid.UUID]
) -> dict[uuid.UUID, DisputeStanding]:
    """Return how the reviewer stands to each of some units, with one statement.

    Args:
        session: The caller's async session; it only reads.
        viewer: The reviewer.
        assignment_ids: The units, at most a page of them.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
    """
    unit = AnnotationReviewUnit
    sees = and_(_was_ruled(), or_(can_read_dispute(viewer), ruled_by(viewer)))
    rows = await session.execute(
        select(
            unit.assignment_id,
            _reviewed_by(viewer),
            and_(_is_arbiter(viewer), _annotated_by(viewer), not_(_reviewed_by(viewer))),
            can_rule(viewer),
            sees,
        ).where(unit.assignment_id.in_(assignment_ids))
    )
    return {row[0]: DisputeStanding(*(bool(each) for each in row[1:])) for row in rows}


async def open_among(
    session: AsyncSession,
    task_id: uuid.UUID,
    arbiters: Arbiters,
    assignment_ids: Collection[uuid.UUID],
) -> frozenset[uuid.UUID]:
    """Return which of some units of the task a project leader can rule on now.

    Args:
        session: The caller's async session; it only reads.
        task_id: The task.
        arbiters: Its arbiters as they are now.
        assignment_ids: The units; found by their keys, whatever the task holds. Whichever was
            excluded is not open.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
    """
    unit = AnnotationReviewUnit
    if not assignment_ids:
        return frozenset()
    found = await session.scalars(
        select(unit.assignment_id).where(
            unit.assignment_id.in_(assignment_ids),
            # Through a function, which no index serves: the units are found by their keys.
            func.coalesce(unit.task_id, unit.task_id) == task_id,
            open_to_leader(arbiters),
            not_excluded(),
        )
    )
    return frozenset(found)
