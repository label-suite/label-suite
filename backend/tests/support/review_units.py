"""Prepared review units, for tests that are about something else than sending a review.

A review is sent for real with ``tests/support/review_sending.py``. What is here writes the rows the
way the real write leaves them: many reviews at once, reviews of an earlier cycle, and states a test
only needs to find. The helpers that store a submitted annotation store its unit with
``pending_unit``, as the first submission does. ``give_unit`` hands a unit to a reviewer,
``review_unit`` leaves what sending a review leaves, and ``add_review_draft`` what saving decisions
does. Nothing bypasses a database constraint. The content is made up and holds no ground-truth
answer (Hard Rule 6).
"""

import uuid
from collections.abc import Mapping
from datetime import datetime
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
)

from app.modules.task.answer_revision import review_revision
from app.modules.task.decision_payload import DraftDecision, build
from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewRevision,
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
)
from app.modules.task.models.review_drafts import AnnotationReviewDraft

__all__ = [
    "REVIEWED_AT",
    "add_review_draft",
    "decided",
    "give_unit",
    "pending_unit",
    "review_unit",
    "seen_answer",
    "unit_holder",
    "units_of_other_items",
]

REVIEWED_AT = datetime.fromisoformat("2026-12-21T09:00:00+00:00")
"""When a prepared review was sent, unless a test says otherwise."""


def pending_unit(slot: TaskAnnotationAssignment) -> AnnotationReviewUnit:
    """Return the unit of a slot that was just submitted, not added yet; nobody has it."""
    return AnnotationReviewUnit(
        assignment_id=slot.id,
        task_id=slot.task_id,
        run_id=slot.task_run_id,
        dataset_item_id=slot.dataset_item_id,
        review_version=0,
    )


async def give_unit(db: AsyncSession, assignment_id: uuid.UUID, reviewer: uuid.UUID | None) -> None:
    """Make the unit ``reviewer``'s, or nobody's, and commit."""
    await db.execute(
        update(AnnotationReviewUnit)
        .where(AnnotationReviewUnit.assignment_id == assignment_id)
        .values(reviewer_membership_id=reviewer)
    )
    await db.commit()


async def review_unit(
    db: AsyncSession,
    assignment_id: uuid.UUID,
    reviewer: uuid.UUID,
    *,
    times: int = 1,
    settled: bool = False,
    at: datetime = REVIEWED_AT,
    decided: Mapping[str, Any] | None = None,
) -> None:
    """Leave ``times`` reviews of the unit by ``reviewer``, the last one at ``at``; commit.

    Args:
        db: The test session; committed.
        assignment_id: The unit's slot.
        reviewer: The reviewer's membership; the unit is theirs from now on.
        times: How often they sent it.
        settled: Whether the last review finalized the unit.
        at: When it was sent.
        decided: What each of them decided; nothing without it.
    """
    await db.execute(
        update(AnnotationReviewUnit)
        .where(AnnotationReviewUnit.assignment_id == assignment_id)
        .values(
            reviewer_membership_id=reviewer,
            review_version=times,
            reviewed_at=at,
            settled_at=at if settled else None,
        )
    )
    db.add_all(
        AnnotationReviewRevision(
            assignment_id=assignment_id,
            version=version,
            answer_version=1,
            decision_payload=dict(decided or {"outputs": []}),
            submitted_at=at,
        )
        for version in range(1, times + 1)
    )
    await db.commit()


def decided(answer: dict[str, Any]) -> dict[str, Any]:
    """Return a stored review that could not decide any output type of this answer."""
    return {
        "outputs": [
            {
                "output_key": each["outputType"],
                "decision": "bypass",
                "reason": "",
                "answer_changed": False,
                "answer": {
                    "kind": each["outputType"],
                    "value": each["value"],
                    "bypassed": each["bypassed"],
                    "bypass_reason": each["bypassReason"],
                },
            }
            for each in answer["outputs"]
        ]
    }


async def add_review_draft(
    db: AsyncSession, assignment_id: uuid.UUID, reviewer: uuid.UUID, *, mark: str = "made up"
) -> uuid.UUID:
    """Store a valid draft of ``reviewer`` on the unit, with ``mark`` in it; commit."""
    unit = await db.get_one(AnnotationReviewUnit, assignment_id, populate_existing=True)
    draft = AnnotationReviewDraft(
        id=uuid.uuid4(),
        task_id=unit.task_id,
        run_id=unit.run_id,
        assignment_id=assignment_id,
        reviewer_membership_id=reviewer,
        decision_payload=build(
            [DraftDecision("single_label", "modify", mark, edited=False, answer_mark="0" * 64)]
        ),
        version=1,
        updated_at=REVIEWED_AT,
    )
    db.add(draft)
    await db.commit()
    return draft.id


async def units_of_other_items(db: AsyncSession | AsyncConnection) -> int:
    """Return how many units are on another item than their slot; it must be none."""
    unit, slot = AnnotationReviewUnit, TaskAnnotationAssignment
    found = await db.execute(
        select(func.count())
        .select_from(unit)
        .join(slot, slot.id == unit.assignment_id)
        .where(unit.dataset_item_id != slot.dataset_item_id)
    )
    return found.scalar_one()


async def unit_holder(db: AsyncSession, assignment_id: uuid.UUID) -> uuid.UUID | None:
    """Return whose the unit is as committed now; it must exist."""
    await db.rollback()
    found = await db.execute(
        select(AnnotationReviewUnit.reviewer_membership_id).where(
            AnnotationReviewUnit.assignment_id == assignment_id
        )
    )
    return found.scalar_one()


async def seen_answer(db: AsyncSession, assignment_id: uuid.UUID) -> str:
    """Return the mark of the submitted answer a reviewer sees now."""
    await db.rollback()
    record = AnnotationRecord
    found = await db.execute(
        select(record.id, record.version).where(
            record.assignment_id == assignment_id, record.status == "submitted"
        )
    )
    mark = review_revision(assignment_id, *found.tuples().one())
    await db.rollback()
    return mark
