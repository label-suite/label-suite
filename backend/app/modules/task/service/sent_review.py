"""What is read back of the reviews of a unit.

Spec 04-02 §當事審核員重入爭議單位, §定稿結果卡; annotation-review-submission D6, D8.

While a unit is in dispute only the account that sent its review reads it back, also from off the
roster or with another membership; to everybody else it is as if there were none. Once it is
settled, whoever may open it gets the card: which way it went, who decided what about each item that
was in dispute, and what he can still review himself. The reasons and the answers in the history do
not leave this file (``conflict_chain``).

Only ``review_unit_reader`` uses it, in the snapshot the unit was found in.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_formats import AnswerFormat
from app.modules.task.conflict_chain import conflict_chain
from app.modules.task.history_types import HistoryContentRow
from app.modules.task.repository import AnnotationTaskRow
from app.modules.task.repository.review_revisions import (
    ReviewRevisionRepository,
    RevisionRow,
    UnitStanding,
)
from app.modules.task.repository.reviewer_share import Remaining, ReviewerShareRepository
from app.modules.task.schemas.annotation_answers import AnswerValue
from app.modules.task.schemas.review_workspace import (
    OwnReviewData,
    OwnReviewOutputData,
    ReviewConflictData,
    ReviewConflictStepData,
    ReviewFinalCardData,
    ReviewRemainingData,
    ReviewRoute,
)
from app.modules.task.service.history_reader import HistoryReader
from app.modules.task.service.review_viewer import LocatedUnit

__all__ = ["SentReview", "SentReviewReader"]


@dataclass(frozen=True, slots=True)
class SentReview:
    """What was read of the reviews of a unit, before anything is made of it.

    Attributes:
        revision: What to send with the next review; ``None`` when none can be sent.
        own: The last review, when the viewer's account sent it and the unit is in dispute.
        route: The way a settled unit went.
        events: The history of a settled unit that was in dispute, the oldest first.
        is_own: Whether the viewer reviewed the unit.
        remaining: What he can still review; ``None`` when the unit is not settled.
    """

    revision: str | None
    own: RevisionRow | None = field(default=None, repr=False)
    route: ReviewRoute | None = None
    events: Sequence[HistoryContentRow] = field(default=(), repr=False)
    is_own: bool = False
    remaining: Remaining | None = None

    @property
    def review(self) -> OwnReviewData | None:
        """The viewer's own review, as he sent it."""
        if self.own is None:
            return None
        return OwnReviewData(
            outputs=[
                OwnReviewOutputData(
                    output_type=each["output_key"],
                    decision=each["decision"],
                    reason=each["reason"],
                    value=each["answer"]["value"],
                    bypassed=each["answer"]["bypassed"],
                    bypass_reason=each["answer"]["bypass_reason"],
                )
                for each in self.own.decision_payload["outputs"]
            ]
        )

    def final_card(self, forms: Callable[[str], AnswerFormat]) -> ReviewFinalCardData | None:
        """Return the card of a settled unit; comparing large answers takes a while."""
        if self.remaining is None:
            return None
        return ReviewFinalCardData(
            conflicts=[
                ReviewConflictData(
                    output_type=each.output_type,
                    # Published as one of the shapes, and given back as it is.
                    item=cast("AnswerValue", each.item),
                    steps=[
                        ReviewConflictStepData(
                            role=step.role,
                            name=step.name,
                            deleted_code=step.deleted_code,
                            at=step.at,
                            decision=step.decision,
                        )
                        for step in each.steps
                    ],
                )
                for each in conflict_chain(self.events, forms, own=self.is_own)
            ],
            remaining=ReviewRemainingData(
                count=self.remaining.count, has_blocked=self.remaining.has_blocked
            ),
            results=[],
            basis=[],
            left_out=[],
            undecidable_with=[],
        )


def _route(standing: UnitStanding) -> ReviewRoute | None:
    """Return the way a unit went that its own reviewer settled, ``None`` for any other.

    His review settles it at the moment it is sent. Whoever settles it otherwise does so later.
    """
    if standing.settled_at is None or standing.settled_at != standing.reviewed_at:
        return None
    return "direct" if standing.review_version == 1 else "revised"


class SentReviewReader:
    """Reads the reviews of one unit; only reads, in the caller's snapshot.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._revisions = ReviewRevisionRepository(db)
        self._shares = ReviewerShareRepository(db)
        self._history = HistoryReader(db)

    async def read_sent(self, row: AnnotationTaskRow, located: LocatedUnit) -> SentReview:
        """Read what the viewer may know of the reviews of a unit.

        Args:
            row: The task as he sees it.
            located: The unit and what he can do with it.

        Raises:
            Exception: Whatever a read raises, unchanged.
        """
        unit, viewer = located.unit, located.viewer
        if unit.state == "pending":
            return SentReview("0" if located.branch == "reviewable" else None)
        if unit.state == "disputed":
            own = await self._revisions.latest_own(unit.assignment_id, viewer.user_id)
            can_change = own is not None and located.branch == "own_dispute"
            return SentReview(str(own.version) if own and can_change else None, own=own)
        standing = await self._revisions.standing(unit.assignment_id)
        route = _route(standing)
        events: Sequence[HistoryContentRow] = ()
        # The first review settled it, so nothing was ever in dispute.
        if route != "direct":
            reader = await self._history.viewer(row.task_id, viewer.user_id, "reviewer")
            if reader is not None:
                events = await self._history.settled_chain(reader, unit.assignment_id)
        return SentReview(
            None,
            route=route,
            events=events,
            is_own=unit.reviewer_membership_id in viewer.membership_ids,
            remaining=await self._shares.remaining(viewer, standing.run_id),
        )
