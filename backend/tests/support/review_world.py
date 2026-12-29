"""The review units of a ``World``, alike in two that differ in a test set (#1228, #1478).

The reviewer of ``annotation_world`` gets units of every kind by their place in the list, so that
two worlds may only differ in what the protected half of their datasets says (Hard Rule 6).
"""

import uuid

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.task.models import (
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskMembership,
    TaskReviewerRosterMember,
    TaskRunItem,
)
from tests.factories.tasks import add_membership
from tests.support.annotation_list import member_of
from tests.support.annotation_world import World
from tests.support.history import add_slot_on
from tests.support.review_units import give_unit, review_unit
from tests.support.task_list import user_id_of

__all__ = ["REVIEWER_MAIL", "set_up_review", "units_of_run"]

REVIEWER_MAIL = "reviewer@example.com"


async def units_of_run(db: AsyncSession) -> list[tuple[uuid.UUID, uuid.UUID, int]]:
    """Return every unit with its item and the item's place, in list order."""
    slot, listed, unit = TaskAnnotationAssignment, TaskRunItem, AnnotationReviewUnit
    rows = await db.execute(
        select(slot.id, slot.dataset_item_id, listed.list_position)
        .join(unit, unit.assignment_id == slot.id)
        .join(
            listed,
            (listed.task_run_id == slot.task_run_id)
            & (listed.dataset_item_id == slot.dataset_item_id),
        )
        .order_by(listed.list_position, slot.slot_no)
    )
    found = [(row[0], row[1], row[2]) for row in rows]
    await db.commit()
    return found


async def set_up_review(world: World) -> dict[str, str]:
    """Give the reviewer units of every kind, by their place, and return what is random by name.

    Every annotator gets a name of his own, so that no code made from an account is told.
    """
    db, task_id = world.db, world.task_id
    member = await member_of(db, task_id, REVIEWER_MAIL, "reviewer")
    db.add(
        TaskReviewerRosterMember(
            task_id=task_id, reviewer_membership_id=member, can_arbitrate=False, sort_order=9
        )
    )
    others = (
        await db.scalars(
            select(TaskMembership.id).where(
                TaskMembership.task_id == task_id,
                TaskMembership.task_role == "reviewer",
                TaskMembership.id != member,
            )
        )
    ).all()
    await db.commit()
    names = {}
    annotators = await db.execute(
        select(TaskMembership.id, User.id, User.email)
        .join(User, User.id == TaskMembership.user_id)
        .where(TaskMembership.task_id == task_id, TaskMembership.task_role == "annotator")
    )
    for membership_id, user_id, email in annotators.all():
        names[str(membership_id)] = f"<{email}>"
        await db.execute(update(User).where(User.id == user_id).values(name=f"人 {email}"))
    await db.commit()
    units = await units_of_run(db)
    assert len(units) >= 6
    for number, (slot, _, position) in enumerate(units):
        names[str(slot)] = f"<unit {number} at {position}>"
        await give_unit(db, slot, others[0] if number == 1 else member)
        if number in (2, 3):
            await review_unit(db, slot, member, settled=number == 3)
    # One item he still has to annotate himself.
    own = await add_membership(
        db, task_id=task_id, user_id=await user_id_of(db, REVIEWER_MAIL), task_role="annotator"
    )
    await add_slot_on(db, units[4][0], own.id)
    await db.commit()
    return names
