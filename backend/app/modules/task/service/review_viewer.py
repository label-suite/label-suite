"""Who a reviewer is in a task and what he may do with a unit (annotation-review-unit D2, D6).

Reading a unit, saving decisions and, later, sending them ask the same questions here, so none of
them can answer another way. What somebody still has to annotate himself is asked before anything
is known of a unit: whoever is refused for that must not learn whether there is one.
"""

import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.modules.task.errors import ReviewOwnItemPendingError
from app.modules.task.repository import AnnotationTaskRow, ReviewUnitRow
from app.modules.task.repository.arbitration_rules import dispute_standings
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.review_branch import (
    NO_DISPUTE,
    BranchFacts,
    DisputeStanding,
    ReviewBranch,
    ReviewViewer,
    review_branch,
)
from app.modules.task.service.review_facts import find_unit

__all__ = ["LocatedUnit", "ReviewViewer", "ReviewViewerReader"]


@dataclass(frozen=True, slots=True)
class LocatedUnit:
    """A unit, who asks for it and what he can do with it.

    Attributes:
        viewer: The reviewer.
        unit: The unit as it is in this transaction.
        branch: What he can do with it; never ``empty``.
    """

    viewer: ReviewViewer
    unit: ReviewUnitRow
    branch: ReviewBranch


def _branch(
    viewer: ReviewViewer, unit: ReviewUnitRow | None, standing: DisputeStanding = NO_DISPUTE
) -> ReviewBranch:
    return review_branch(
        BranchFacts(
            state=None if unit is None else unit.state,
            on_roster=viewer.on_roster,
            is_own=unit is not None and unit.reviewer_membership_id == viewer.membership_id,
            standing=standing,
        )
    )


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
            membership_ids=frozenset(each.id for each in found if each.task_role == "reviewer"),
            annotator_membership_ids=frozenset(
                each.id for each in found if each.task_role == "annotator"
            ),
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
        if unit is None:
            return _branch(viewer, None)
        return (await self.branches(viewer, [unit]))[unit.assignment_id]

    async def branches(
        self, viewer: ReviewViewer, units: Sequence[ReviewUnitRow]
    ) -> Mapping[uuid.UUID, ReviewBranch]:
        """Return what the reviewer can do with each of some units, with one read at most.

        Raises:
            RuntimeError: A unit is assigned and reviewed in a way that cannot be.
            Exception: Whatever the read raises, unchanged.
        """
        disputed = [unit.assignment_id for unit in units if unit.state == "disputed"]
        standings = await dispute_standings(self._db, viewer, disputed) if disputed else {}
        return {
            unit.assignment_id: _branch(viewer, unit, standings.get(unit.assignment_id, NO_DISPUTE))
            for unit in units
        }

    async def locate(
        self, row: AnnotationTaskRow, run_id: uuid.UUID, user_id: uuid.UUID, unit_id: uuid.UUID
    ) -> LocatedUnit:
        """Return the unit a reviewer names and what he can do with it.

        First only the slot is looked up, for its item; then whether he still has to annotate that
        item himself; and only then whether there is a unit. So that refusal tells nothing of the
        unit, not even that there is one.

        Args:
            row: The task as the reviewer sees it.
            run_id: The run he looks at.
            user_id: His account.
            unit_id: The unit he names.

        Raises:
            NotFoundError: The run has no such slot, it was excluded or nobody has submitted it.
            ReviewOwnItemPendingError: He still has to annotate the item himself.
            RuntimeError: The unit is assigned and reviewed in a way that cannot be.
            Exception: Whatever a read raises, unchanged.
        """
        slot = await self._viewers.slot(run_id, unit_id)
        if slot is None:
            raise NotFoundError
        if await self.own_open_items(run_id, user_id, [slot.item_id]):
            raise ReviewOwnItemPendingError
        unit = await find_unit(self._db, row.task_id, unit_id)
        if unit is None:
            raise NotFoundError
        viewer = await self.viewer(row.task_id, user_id, row.membership_id)
        return LocatedUnit(viewer, unit, await self.branch(viewer, unit))
