"""Prepared review units, until reviews can really be sent (#1229 replaces what reviews here).

The helpers that store a submitted annotation store its unit with ``pending_unit``, as the first
submission does. ``give_unit`` hands a unit to a reviewer, ``review_unit`` leaves what sending a
review will leave, and ``add_review_draft`` what saving decisions will. ``send_review`` sends one in
a transaction of its own, with the locks and in the order #1229 has to keep. Everything is written
the way those will write it, and nothing bypasses a database constraint. The content is made up
and holds no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Mapping
from datetime import datetime
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
)

from app.core.clock import utc_now
from app.modules.task.answer_revision import review_revision
from app.modules.task.decision_payload import DraftDecision, build
from app.modules.task.history_types import HistoryItem, HistoryWrite
from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewRevision,
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskMembership,
)
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.repository import AnnotationWorkRepository, TaskMemberWriteRepository
from app.modules.task.service.history_writer import record_history
from app.modules.task.service.review_facts import lock_for_review
from app.modules.task.work_timing import work_timing

__all__ = [
    "REVIEWED_AT",
    "add_review_draft",
    "give_unit",
    "pending_unit",
    "review_unit",
    "seen_answer",
    "send_review",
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


async def send_review(
    engine: AsyncEngine,
    assignment_id: uuid.UUID,
    reviewer: uuid.UUID,
    seen: str,
    *,
    settled: bool = False,
) -> bool:
    """Send a review on a connection of its own; return whether it was written.

    These are steps 2 to 7 of the change's system-design §給 #1229 的接點, which #1229 takes the
    place of: the refusals that come before and the end of the round after are not here.

    Args:
        engine: The engine of the app.
        assignment_id: The unit's slot.
        reviewer: The membership that reviews it.
        seen: The mark of the answer he saw, of ``seen_answer``.
        settled: Whether the review finalizes the unit.
    """
    async with async_sessionmaker(engine)() as db:
        task_id = await db.scalar(
            select(TaskMembership.task_id).where(TaskMembership.id == reviewer)
        )
        assert task_id is not None
        await db.rollback()
        now, locks = utc_now(), TaskMemberWriteRepository(db)
        assert await locks.lock_task(task_id, None, now)
        await locks.lock_member(task_id, reviewer)
        unit = await lock_for_review(db, task_id, assignment_id)
        if unit is None:
            return False
        run_id = await db.scalar(
            select(AnnotationReviewUnit.run_id).where(
                AnnotationReviewUnit.assignment_id == assignment_id
            )
        )
        assert run_id is not None
        record = await AnnotationWorkRepository(db).submitted_record(run_id, assignment_id)
        if record is None or review_revision(assignment_id, record.id, record.version) != seen:
            return False
        version = await db.scalar(
            update(AnnotationReviewUnit)
            .where(AnnotationReviewUnit.assignment_id == assignment_id)
            .values(
                reviewer_membership_id=reviewer,
                review_version=AnnotationReviewUnit.review_version + 1,
                reviewed_at=now,
                settled_at=now if settled else None,
            )
            .returning(AnnotationReviewUnit.review_version)
        )
        assert version is not None
        revision = AnnotationReviewRevision(
            id=uuid.uuid4(),
            assignment_id=assignment_id,
            version=version,
            answer_version=record.version,
            decision_payload={"outputs": []},
            submitted_at=now,
        )
        db.add(revision)
        await db.flush()
        await record_history(
            db,
            HistoryWrite(
                task_id=task_id,
                actor_membership_id=reviewer,
                actor_task_role="reviewer",
                account_session_id=None,
                at=now,
                timing=work_timing(now, 1_000, now),
                items=(
                    HistoryItem(
                        assignment_id=assignment_id,
                        action="accepted" if settled else "bypassed",
                        output_key="single_label",
                        reason="" if settled else "made up",
                        answer_changed=False,
                        snapshot=None,
                        source_id=revision.id,
                    ),
                ),
            ),
        )
        await db.commit()
    return True
