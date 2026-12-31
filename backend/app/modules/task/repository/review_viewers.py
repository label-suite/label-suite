"""What decides what a reviewer sees of a unit (repository layer; annotation-review-unit D2, D6).

Whether he is on the roster, which items he still has to annotate himself and who submitted an
item. No answer and no review is read. Every statement asks for whole keys, so none of them takes
longer in a larger run.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass

from sqlalchemy import ScalarSelect, Select, and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from app.core.db import constant
from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskMembership,
    TaskReviewerRosterMember,
    TaskRunItem,
)
from app.modules.task.review_branch import ReviewViewer

__all__ = [
    "ItemAnnotator",
    "ItemSlot",
    "ReviewViewerRepository",
    "ReviewerMembership",
    "listed_slots",
    "own_open_slots",
    "of_submission",
]


@dataclass(frozen=True, slots=True)
class ReviewerMembership:
    """One membership as a reviewer or an annotator that an account has or had in a task.

    Attributes:
        id: The membership.
        task_role: Which of the two it is.
        on_roster: Whether it is on the roster and active.
        can_arbitrate: Whether it is there as an arbiter.
    """

    id: uuid.UUID
    task_role: str
    on_roster: bool
    can_arbitrate: bool


@dataclass(frozen=True, slots=True)
class ItemSlot:
    """A slot that was not excluded, with its item.

    Attributes:
        slot_id: The slot.
        item_id: The item.
        position: The item's place in the run's list, from 1.
    """

    slot_id: uuid.UUID
    item_id: uuid.UUID
    position: int


@dataclass(frozen=True, slots=True)
class ItemAnnotator:
    """Who submitted a slot of an item or, before that, who holds it.

    Attributes:
        slot_id: The slot.
        membership_id: The annotator's membership.
        user_id: The account.
        submitted: Whether it was submitted; a draft is not told apart from nothing.
    """

    slot_id: uuid.UUID
    membership_id: uuid.UUID
    user_id: uuid.UUID
    submitted: bool


def of_submission[T](column: InstrumentedAttribute[T]) -> ScalarSelect[T]:
    """Return a column of the submitted record of a slot; ``NULL`` when nobody submitted it.

    It is looked up for each slot instead of joined, see ``listed_slots``. Who only has to know
    whether there is one asks for the ID, so that the statement does not read whose it is.
    """
    slot = TaskAnnotationAssignment
    return (
        select(column)
        .where(
            AnnotationRecord.run_id == slot.task_run_id,
            AnnotationRecord.assignment_id == slot.id,
            AnnotationRecord.status == constant("submitted"),
            # As in ``review_units``: SQLite needs it to use the index.
            AnnotationRecord.status != constant("abandoned"),
        )
        .correlate(slot)
        .scalar_subquery()
    )


def listed_slots() -> Select[uuid.UUID, uuid.UUID, int]:
    """Select the slots that were not excluded, with the place of their item.

    The place is looked up for each slot instead of joined: while its statistics do not know the
    run, PostgreSQL would join by going through the whole list.
    """
    slot, listed = TaskAnnotationAssignment, TaskRunItem
    place = (
        select(listed.list_position)
        .where(
            listed.task_run_id == slot.task_run_id,
            listed.dataset_item_id == slot.dataset_item_id,
        )
        .correlate(slot)
        .scalar_subquery()
        .label("place")
    )
    return (
        select(slot.id, slot.dataset_item_id, place)
        .outerjoin(TaskAnnotationExclusion, TaskAnnotationExclusion.assignment_id == slot.id)
        .where(TaskAnnotationExclusion.id.is_(None))
    )


def own_open_slots(run_id: uuid.UUID, user_id: uuid.UUID) -> Select[uuid.UUID]:
    """Return the statement of the items an account still has to annotate itself in a run.

    A slot nobody began and one with a saved draft count; one that is submitted, excluded or held
    by somebody else does not. It is the condition of ``UnitRow.open_work``. Whoever uses it names
    the items, so that the slots are found by a whole key.
    """
    slot, member = TaskAnnotationAssignment, TaskMembership
    return (
        select(slot.dataset_item_id)
        .join(member, member.id == slot.assignee_membership_id)
        .outerjoin(TaskAnnotationExclusion, TaskAnnotationExclusion.assignment_id == slot.id)
        .where(
            slot.task_run_id == run_id,
            member.user_id == user_id,
            TaskAnnotationExclusion.id.is_(None),
            of_submission(AnnotationRecord.id).is_(None),
        )
    )


class ReviewViewerRepository:
    """Reads what the branch of a unit depends on; never commits.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def memberships(self, task_id: uuid.UUID, user_id: uuid.UUID) -> list[ReviewerMembership]:
        """Return every membership the account has or had in the two roles, the removed ones too.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        member, roster = TaskMembership, TaskReviewerRosterMember
        rows = await self._session.execute(
            select(member.id, member.task_role, member.membership_status, roster.can_arbitrate)
            .outerjoin(
                roster,
                and_(roster.task_id == member.task_id, roster.reviewer_membership_id == member.id),
            )
            .where(
                member.task_id == task_id,
                member.user_id == user_id,
                member.task_role.in_(("reviewer", "annotator")),
            )
        )
        found = []
        for membership_id, task_role, status, arbitrates in rows:
            # Without a row on the roster the flag is NULL.
            on_roster = status == "active" and arbitrates is not None
            found.append(
                ReviewerMembership(
                    membership_id, task_role, on_roster, on_roster and bool(arbitrates)
                )
            )
        return found

    async def viewer(
        self, task_id: uuid.UUID, user_id: uuid.UUID, membership_id: uuid.UUID
    ) -> ReviewViewer:
        """Return the reviewer.

        Args:
            task_id: The task.
            user_id: The account.
            membership_id: His active membership as a reviewer of the task.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found = await self.memberships(task_id, user_id)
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

    async def first_slot(self, run_id: uuid.UUID, item_id: uuid.UUID) -> ItemSlot | None:
        """Return the first slot of an item of the run; ``None`` when all of them were excluded.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        query = (
            listed_slots()
            .where(slot.task_run_id == run_id, slot.dataset_item_id == item_id)
            .order_by(slot.slot_no)
        )
        row = (await self._session.execute(query.limit(1))).one_or_none()
        return None if row is None else ItemSlot(*row)

    async def slot(self, run_id: uuid.UUID, slot_id: uuid.UUID) -> ItemSlot | None:
        """Return a slot of the run with its item; ``None`` when it is another's or excluded.

        It does not tell whether anybody submitted it.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        # Found by its own key alone: with the run in the condition, PostgreSQL may take an index
        # that begins with the run and go through all of its slots.
        found = listed_slots().add_columns(TaskAnnotationAssignment.task_run_id)
        row = (
            await self._session.execute(found.where(TaskAnnotationAssignment.id == slot_id))
        ).one_or_none()
        if row is None or row.task_run_id != run_id:
            return None
        return ItemSlot(*row[:3])

    async def annotators(self, run_id: uuid.UUID, item_id: uuid.UUID) -> list[ItemAnnotator]:
        """Return the annotators of an item by slot, without excluded slots and those of nobody.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot, member = TaskAnnotationAssignment, TaskMembership
        whose = func.coalesce(
            of_submission(AnnotationRecord.author_membership_id), slot.assignee_membership_id
        )
        rows = await self._session.execute(
            select(
                slot.id,
                member.id,
                member.user_id,
                of_submission(AnnotationRecord.id).is_not(None),
            )
            .select_from(slot)
            .outerjoin(member, member.id == whose)
            .outerjoin(TaskAnnotationExclusion, TaskAnnotationExclusion.assignment_id == slot.id)
            .where(
                slot.task_run_id == run_id,
                slot.dataset_item_id == item_id,
                member.id.is_not(None),
                TaskAnnotationExclusion.id.is_(None),
            )
            .order_by(slot.slot_no)
        )
        return [ItemAnnotator(*row) for row in rows]

    async def accounts_of(
        self, membership_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, uuid.UUID]:
        """Return the account of each membership, also of one that was removed.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        member = TaskMembership
        if not membership_ids:
            return {}
        rows = await self._session.execute(
            select(member.id, member.user_id).where(member.id.in_(membership_ids))
        )
        return {membership_id: user_id for membership_id, user_id in rows}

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
        slot, member = TaskAnnotationAssignment, TaskMembership
        rows = await self._session.execute(
            select(slot.dataset_item_id, member.id, member.user_id)
            .select_from(slot)
            .outerjoin(member, member.id == of_submission(AnnotationRecord.author_membership_id))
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
