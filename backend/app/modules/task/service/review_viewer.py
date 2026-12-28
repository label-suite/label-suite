"""Who a reviewer is in a task and what he may do with a unit (annotation-review-unit D2, D6).

Reading a unit, saving decisions and, later, sending them ask the same questions here, so none of
them can answer another way. What somebody still has to annotate himself is asked before anything
is known of a unit: whoever is refused for that must not learn whether there is one.
"""

import uuid
from collections.abc import Collection
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository import ReviewUnitRow
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.review_branch import BranchFacts, ReviewBranch, review_branch
from app.modules.task.service.review_facts import reviewed_by

__all__ = ["ReviewViewer", "ReviewViewerReader"]


@dataclass(frozen=True, slots=True)
class ReviewViewer:
    """A reviewer as one task knows him.

    Attributes:
        user_id: The account. What he annotated, reviewed or ruled on goes by it.
        membership_id: His present membership. What is assigned to him goes by it.
        membership_ids: Every membership as a reviewer the account has or had in the task.
        on_roster: Whether he is on the roster now.
        can_arbitrate: Whether he is there as an arbiter.
    """

    user_id: uuid.UUID
    membership_id: uuid.UUID
    membership_ids: frozenset[uuid.UUID]
    on_roster: bool
    can_arbitrate: bool


class ReviewViewerReader:
    """Finds what depends on who is asking; reads only, in the caller's transaction.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._viewers = ReviewViewerRepository(db)

    async def viewer(
        self, task_id: uuid.UUID, user_id: uuid.UUID, membership_id: uuid.UUID
    ) -> ReviewViewer:
        """Return the reviewer.

        Args:
            task_id: The task.
            user_id: The account.
            membership_id: His active membership as a reviewer of the task.

        Raises:
            Exception: Whatever the read raises, unchanged.
        """
        found = await self._viewers.memberships(task_id, user_id)
        present = [each for each in found if each.id == membership_id]
        return ReviewViewer(
            user_id=user_id,
            membership_id=membership_id,
            membership_ids=frozenset(each.id for each in found),
            on_roster=any(each.on_roster for each in present),
            can_arbitrate=any(each.can_arbitrate for each in present),
        )

    async def own_open_items(
        self, run_id: uuid.UUID, user_id: uuid.UUID, item_ids: Collection[uuid.UUID]
    ) -> frozenset[uuid.UUID]:
        """Return which of the items the account has to annotate itself before it may review them.

        Raises:
            Exception: Whatever the read raises, unchanged.
        """
        return await self._viewers.own_open_items(run_id, user_id, item_ids)

    async def branch(self, viewer: ReviewViewer, unit: ReviewUnitRow | None) -> ReviewBranch:
        """Return what the reviewer can do with a unit.

        Args:
            viewer: The reviewer.
            unit: The unit as it is now; ``None`` when the annotator has not submitted anything.

        Raises:
            RuntimeError: The unit is assigned and reviewed in a way that cannot be.
            Exception: Whatever the read raises, unchanged.
        """
        reviewed = False
        if unit is not None and unit.reviewed:
            by = await reviewed_by(self._db, [unit.assignment_id])
            reviewed = by.get(unit.assignment_id) == viewer.user_id
        return review_branch(
            BranchFacts(
                state=None if unit is None else unit.state,
                on_roster=viewer.on_roster,
                can_arbitrate=viewer.can_arbitrate,
                reviewed=reviewed,
                is_own=unit is not None and unit.reviewer_membership_id == viewer.membership_id,
            )
        )
