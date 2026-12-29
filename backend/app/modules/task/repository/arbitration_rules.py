"""Who may rule on a unit in dispute, who did, and who may see what came of it.

Repository layer; spec 04-01 §每列的動作：編輯或仲裁, Q49, Q69, Q70; annotation-arbitration D1.

This is the only place that says it. The left column, the list with its actions, what opens, where
a reviewer goes on and the ruling itself all ask here, so nobody is shown a way he cannot go. Each
function is a condition on a row of ``AnnotationReviewUnit``.

It goes by the account and not by the membership: whoever reviewed or annotated the unit stays a
party to it when he leaves and joins again. That somebody still has to annotate the item himself is
no part of it; ``ReviewViewerReader`` asks for that before anything of the unit.
"""

import uuid
from collections.abc import Collection

from sqlalchemy import ColumnElement, and_, false, not_, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationReviewUnit
from app.modules.task.repository.review_units import AUTHOR, in_state
from app.modules.task.review_branch import DisputeStanding, ReviewViewer

__all__ = [
    "can_read_dispute",
    "can_rule",
    "dispute_standings",
    "not_a_party",
    "ruled_by",
]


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
    unit = AnnotationReviewUnit
    return and_(_was_ruled(), unit.ruled_by_membership_id.in_(viewer.membership_ids))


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
