"""The state of an annotation slot as one SQL expression (repository layer; B1, B5).

Every query that shows or counts slots by state uses ``slot_state`` over ``join_slot_state``, so
two pages never tell a slot apart differently. The order is that of spec 03-03 §未指派的標記作業
第 11 條, the same one ``RunProgressRepository.slot_counts`` counts by; that one asks for less and
stays as it is.
"""

from typing import Literal

from sqlalchemy import ColumnElement, Select, and_, case

from app.core.db import constant
from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
)

__all__ = ["SLOT_STATE", "SlotState", "join_slot_state", "slot_state"]

type SlotState = Literal["excluded", "submitted", "unassigned", "draft", "pending"]
"""What a slot is, in the order it is decided: the first that holds.

Excluded; submitted, whoever holds it now; held by nobody; a saved draft; not started.
"""

SLOT_STATE = "slot_state"
"""The label of ``slot_state``. Group by this name: PostgreSQL takes two ``CASE`` with bound
values for different expressions."""


def slot_state() -> ColumnElement[str]:
    """Return the slot's ``SlotState``, for a statement that went through ``join_slot_state``."""
    return case(
        (TaskAnnotationExclusion.id.is_not(None), "excluded"),
        (AnnotationRecord.status == constant("submitted"), "submitted"),
        (TaskAnnotationAssignment.assignee_membership_id.is_(None), "unassigned"),
        (AnnotationRecord.status == constant("saved"), "draft"),
        else_="pending",
    ).label(SLOT_STATE)


def join_slot_state[*Row](statement: Select[*Row]) -> Select[*Row]:
    """Join what the state is decided by to a statement that selects from the slots.

    A slot has at most one exclusion and at most one record that is not abandoned, so it stays
    one row. The statement may then also select ``AnnotationRecord.submitted_at`` of that record.

    The task is left out of the comparison: a foreign key makes it the slot's own, and before
    PostgreSQL has statistics of a new run it would search the whole task for every slot.

    Args:
        statement: A ``SELECT`` whose ``FROM`` has ``TaskAnnotationAssignment``.
    """
    slot = TaskAnnotationAssignment
    return statement.outerjoin(
        TaskAnnotationExclusion, TaskAnnotationExclusion.assignment_id == slot.id
    ).outerjoin(
        AnnotationRecord,
        and_(
            AnnotationRecord.run_id == slot.task_run_id,
            AnnotationRecord.assignment_id == slot.id,
            AnnotationRecord.status != constant("abandoned"),
        ),
    )
