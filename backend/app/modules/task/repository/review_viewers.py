"""What decides what a reviewer sees of a unit (repository layer; annotation-review-unit D2, D6).

Whether he is on the roster, which items he still has to annotate himself and who submitted an
item. No answer and no review is read. Every statement asks for whole keys, so none of them takes
longer in a larger run.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass

from sqlalchemy import Select, and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskMembership,
    TaskReviewerRosterMember,
)
from app.modules.task.repository.slot_states import join_slot_state, slot_state

__all__ = ["ReviewViewerRepository", "ReviewerMembership", "own_open_slots"]


@dataclass(frozen=True, slots=True)
class ReviewerMembership:
    """One membership as a reviewer that an account has or had in a task.

    Attributes:
        id: The membership.
        on_roster: Whether it is on the roster and active.
        can_arbitrate: Whether it is there as an arbiter.
    """

    id: uuid.UUID
    on_roster: bool
    can_arbitrate: bool


def own_open_slots(run_id: uuid.UUID, user_id: uuid.UUID) -> Select[uuid.UUID]:
    """Return the statement of the items an account still has to annotate itself in a run.

    A slot nobody began and one with a saved draft count; one that is submitted, excluded or held
    by somebody else does not. It is the condition of ``UnitRow.open_work``. Whoever uses it names
    the items, so that the slots are found by a whole key.
    """
    slot, member = TaskAnnotationAssignment, TaskMembership
    return join_slot_state(
        select(slot.dataset_item_id)
        .select_from(slot)
        .outerjoin(member, member.id == slot.assignee_membership_id)
    ).where(
        slot.task_run_id == run_id,
        member.user_id == user_id,
        slot_state().in_(("draft", "pending")),
    )


class ReviewViewerRepository:
    """Reads what the branch of a unit depends on; never commits.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def memberships(self, task_id: uuid.UUID, user_id: uuid.UUID) -> list[ReviewerMembership]:
        """Return every membership as a reviewer the account has or had, the removed ones too.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        member, roster = TaskMembership, TaskReviewerRosterMember
        rows = await self._session.execute(
            select(member.id, member.membership_status, roster.can_arbitrate)
            .outerjoin(
                roster,
                and_(roster.task_id == member.task_id, roster.reviewer_membership_id == member.id),
            )
            .where(
                member.task_id == task_id,
                member.user_id == user_id,
                member.task_role == "reviewer",
            )
        )
        found = []
        for membership_id, status, arbitrates in rows:
            # Without a row on the roster the flag is NULL.
            on_roster = status == "active" and arbitrates is not None
            found.append(
                ReviewerMembership(membership_id, on_roster, on_roster and bool(arbitrates))
            )
        return found

    async def own_open_items(
        self, run_id: uuid.UUID, user_id: uuid.UUID, item_ids: Collection[uuid.UUID]
    ) -> frozenset[uuid.UUID]:
        """Return which of the items the account still has to annotate itself in the run.

        Args:
            run_id: The run.
            user_id: The account, whatever membership holds the slot.
            item_ids: The items, at most a page of them.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found = await self._session.scalars(
            own_open_slots(run_id, user_id).where(
                TaskAnnotationAssignment.dataset_item_id.in_(item_ids)
            )
        )
        return frozenset(found)

    async def submitters(
        self, run_id: uuid.UUID, item_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, Mapping[uuid.UUID, uuid.UUID]]:
        """Return who submitted each item: the account of each membership, by item.

        An excluded slot does not count. An item nobody submitted is left out.

        Args:
            run_id: The run.
            item_ids: The items, at most a page of them.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot, record, member = TaskAnnotationAssignment, AnnotationRecord, TaskMembership
        rows = await self._session.execute(
            select(slot.dataset_item_id, member.id, member.user_id)
            .select_from(slot)
            .outerjoin(
                record,
                and_(
                    record.run_id == slot.task_run_id,
                    record.assignment_id == slot.id,
                    record.status == "submitted",
                ),
            )
            .outerjoin(member, member.id == record.author_membership_id)
            .outerjoin(TaskAnnotationExclusion, TaskAnnotationExclusion.assignment_id == slot.id)
            .where(
                slot.task_run_id == run_id,
                slot.dataset_item_id.in_(item_ids),
                member.id.is_not(None),
                TaskAnnotationExclusion.id.is_(None),
            )
        )
        found: dict[uuid.UUID, dict[uuid.UUID, uuid.UUID]] = {}
        for item_id, membership_id, user_id in rows:
            found.setdefault(item_id, {})[membership_id] = user_id
        return dict(found)
