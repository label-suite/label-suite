"""What is read back of the reviews of a unit.

Spec 04-02 §當事審核員重入爭議單位, §定稿結果卡; annotation-review-submission D6, D8.

While a unit is in dispute only the account that sent its review reads it back, also from off the
roster or with another membership; to everybody else it is as if there were none. Once it is
settled, whoever may open it gets the card: which way it went, who decided what about each item that
was in dispute, and what he can still review himself. The final answer is that of its last review,
or the one a ruling and what the project leader made of its rest ended with, which was worked out
once and is read back as it was kept. The
reasons and the answers in the history do not leave this file (``conflict_chain``).

Only ``review_unit_reader`` uses it, in the snapshot the unit was found in.
"""

import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_diff import Output
from app.modules.task.answer_formats import AnswerFormat
from app.modules.task.answer_values import entry_value
from app.modules.task.conflict_chain import VotedItem, conflict_chain
from app.modules.task.history_types import HistoryContentRow
from app.modules.task.repository import AnnotationTaskRow
from app.modules.task.repository.arbitration_rules import had_part
from app.modules.task.repository.resolutions import ResolutionRepository, ResolutionRow
from app.modules.task.repository.review_revisions import (
    ReviewRevisionRepository,
    RevisionRow,
    UnitStanding,
)
from app.modules.task.repository.reviewer_share import Remaining, ReviewerShareRepository
from app.modules.task.repository.rulings import RulingRepository, VoteRow
from app.modules.task.schemas.annotation_answers import AnswerValue
from app.modules.task.schemas.review_workspace import (
    OwnReviewData,
    OwnReviewOutputData,
    ReviewConflictData,
    ReviewConflictStepData,
    ReviewFinalCardData,
    ReviewFinalResultData,
    ReviewLeftOutData,
    ReviewRemainingData,
    ReviewRoute,
    ReviewUndecidableWithData,
)
from app.modules.task.service.history_reader import HistoryReader
from app.modules.task.service.review_viewer import LocatedUnit
from app.modules.task.service.ruling_data import basis_of

__all__ = ["SentReview", "SentReviewReader"]


@dataclass(frozen=True, slots=True)
class SentReview:
    """What was read of the reviews of a unit, before anything is made of it.

    Attributes:
        revision: What to send with the next review; ``None`` when none can be sent.
        own: The last review, when the viewer's account sent it and the unit is in dispute.
        route: The way a settled unit went.
        events: The history of a settled unit that was in dispute, the oldest first.
        votes: The ruling on it, when there was one.
        resolutions: What the project leaders made of what that left.
        final: The answer it ended with, when there was a ruling.
        had_part: Whether the viewer reviewed the unit or ruled on it.
        remaining: What he can still review; ``None`` when the unit is not settled.
    """

    revision: str | None
    own: RevisionRow | None = field(default=None, repr=False)
    route: ReviewRoute | None = None
    events: Sequence[HistoryContentRow] = field(default=(), repr=False)
    votes: Sequence[VoteRow] = field(default=(), repr=False)
    resolutions: Sequence[ResolutionRow] = field(default=(), repr=False)
    final: Mapping[str, Any] | None = field(default=None, repr=False)
    had_part: bool = False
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

    def final_card(
        self, forms: Callable[[str], AnswerFormat], reviewed: Sequence[Output]
    ) -> ReviewFinalCardData | None:
        """Return the card of a settled unit; comparing large answers takes a while.

        Args:
            forms: The registered shape of an output type.
            reviewed: The submitted answer, which is the final one when everything was accepted.
        """
        if self.remaining is None:
            return None
        keys = {vote.id: vote.item_key for vote in self.votes}
        votes = {vote.id: VotedItem(vote.item_key, vote.choice) for vote in self.votes} | {
            each.id: VotedItem(keys[each.vote_id], each.action) for each in self.resolutions
        }
        # Of a way this program does not know it does not say what the unit ended with.
        nothing = {"basis": (), "left_out": (), "undecidable_with": ()}
        reviewed_alone = {"outputs": reviewed if self.route is not None else (), **nothing}
        final: Mapping[str, Any] = self.final or reviewed_alone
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
                            is_ruling=step.is_ruling,
                        )
                        for step in each.steps
                    ],
                )
                for each in conflict_chain(self.events, forms, own=self.had_part, votes=votes)
            ],
            remaining=ReviewRemainingData(
                count=self.remaining.count, has_blocked=self.remaining.has_blocked
            ),
            results=[
                ReviewFinalResultData(
                    output_type=each["kind"],
                    value=each["value"],
                    bypassed=each["bypassed"],
                    bypass_reason=each["bypass_reason"],
                    excluded=self._left_out(final, each["kind"]),
                )
                for each in final["outputs"]
            ],
            basis=[basis_of(each, self.votes[0].ruled_as) for each in final["basis"]],
            left_out=[
                ReviewLeftOutData(
                    output_type=each["output_key"],
                    relation=cast("AnswerValue", entry_value("relations", each["relation"])),
                )
                for each in final["left_out"]
            ],
            undecidable_with=[
                ReviewUndecidableWithData(output_type=each["output_key"], source=each["source"])
                for each in final["undecidable_with"]
            ],
        )

    def _left_out(self, final: Mapping[str, Any], kind: str) -> list[AnswerValue]:
        """Return what was left out of an output type, each alone.

        ``None`` stands for the whole output type, and for an item that only the reviewer had when
        the viewer had no part in the unit: he is not told which one it is.
        """
        return [
            cast("AnswerValue", each["item"])
            if self.had_part or not each["only_reviewer"]
            else None
            for each in final.get("excluded", ())
            if each["output_key"] == kind
        ]


def _route(standing: UnitStanding, *, ruled: bool, resolved: bool) -> ReviewRoute | None:
    """Return the way a settled unit went, ``None`` for one this program does not know.

    A review settles it at the moment it is sent. Whoever settles it otherwise does so later.
    """
    if resolved:
        return "exception"
    if ruled:
        return "arbitration"
    if standing.settled_at is None or standing.settled_at != standing.reviewed_at:
        return None
    return "direct" if standing.review_version == 1 else "revised"


class SentReviewReader:
    """Reads the reviews of one unit; only reads, in the caller's snapshot.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._rulings = RulingRepository(db)
        self._resolutions = ResolutionRepository(db)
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
            can_change = located.branch == "own_dispute" and not unit.ruled
            return SentReview(str(own.version) if own and can_change else None, own=own)
        standing = await self._revisions.standing(unit.assignment_id)
        events: Sequence[HistoryContentRow] = ()
        votes: Sequence[VoteRow] = ()
        resolutions: Sequence[ResolutionRow] = ()
        finals: Mapping[uuid.UUID, Mapping[str, Any]] = {}
        if unit.ruled:
            votes = await self._rulings.votes(unit.assignment_id)
            resolutions = await self._resolutions.of_unit(unit.assignment_id)
            finals = await self._rulings.final_answers([unit.assignment_id])
        route = _route(standing, ruled=unit.ruled, resolved=bool(resolutions))
        # The first review settled it, so nothing was ever in dispute.
        if route != "direct":
            reader = await self._history.viewer(row.task_id, viewer.user_id, "reviewer")
            if reader is not None:
                events = await self._history.settled_chain(reader, unit.assignment_id)
        return SentReview(
            None,
            route=route,
            events=events,
            votes=votes,
            resolutions=resolutions,
            final=finals.get(unit.assignment_id),
            had_part=await had_part(self._db, viewer, unit.assignment_id),
            remaining=await self._shares.remaining(viewer, standing.run_id),
        )
