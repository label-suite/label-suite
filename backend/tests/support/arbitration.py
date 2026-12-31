"""Ruling on disputes through the real route (spec 04-02 §仲裁版面, #1350).

``leave_ruled`` is no ruling: it writes that there was one, for tests of who has what to do with
such a unit. The rulings are made up and hold no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewRevision,
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
)
from app.modules.task.models.rulings import AnnotationArbitrationVote
from app.modules.task.work_states import RuledAs
from tests.support.annotation_writes import STARTED

__all__ = ["RULED_AT", "annotated_by", "arbitration_body", "leave_ruled", "ruled"]

RULED_AT = datetime.fromisoformat("2026-12-21T10:00:00+00:00")
"""When a unit was ruled on by ``leave_ruled``."""


def ruled(
    output_type: str = "single_label",
    item_key: str = "whole",
    choice: str | None = "reviewer",
    *,
    reason: str = "",
    **changes: Any,
) -> dict[str, Any]:
    """Return the ruling on one item as it is sent."""
    return {
        "outputType": output_type,
        "itemKey": item_key,
        "choice": choice,
        "reason": reason,
    } | changes


def arbitration_body(
    items: Sequence[dict[str, Any]] | None = None, review_revision: str = "1", **changes: Any
) -> dict[str, Any]:
    """Return the body that sends these rulings."""
    return {
        "reviewRevision": review_revision,
        "startedAt": STARTED,
        "leadTimeMs": 42_000,
        "items": [ruled()] if items is None else list(items),
    } | changes


async def annotated_by(db: AsyncSession, slot: uuid.UUID, member: uuid.UUID) -> None:
    """Make a submitted annotation and its slot this annotator's; commit."""
    record, held = AnnotationRecord, TaskAnnotationAssignment
    await db.execute(
        update(record).where(record.assignment_id == slot).values(author_membership_id=member)
    )
    await db.execute(update(held).where(held.id == slot).values(assignee_membership_id=member))
    await db.commit()


async def leave_ruled(
    db: AsyncSession,
    slot: uuid.UUID,
    member: uuid.UUID,
    *,
    settled: bool = False,
    ruled_as: RuledAs = "arbiter",
    reason: str = "",
) -> None:
    """Write that this membership ruled on a disputed unit whose label is its one item; commit.

    Nothing is checked and nothing else is left of it: no final answer and no history.
    """
    unit = await db.get_one(AnnotationReviewUnit, slot, populate_existing=True)
    review = await db.scalar(
        select(AnnotationReviewRevision.id)
        .where(AnnotationReviewRevision.assignment_id == slot)
        .order_by(AnnotationReviewRevision.version.desc())
        .limit(1)
    )
    db.add(
        AnnotationArbitrationVote(
            task_id=unit.task_id,
            run_id=unit.run_id,
            assignment_id=slot,
            review_revision_id=review,
            item_no=1,
            output_key="single_label",
            item_key="whole",
            item_digest="0" * 64,
            choice="reviewer" if settled else "neither",
            reason=reason,
            ruled_by_membership_id=member,
            ruled_at=RULED_AT,
            ruled_as=ruled_as,
        )
    )
    await db.flush()
    await db.execute(
        update(AnnotationReviewUnit)
        .where(AnnotationReviewUnit.assignment_id == slot)
        .values(
            ruled_at=RULED_AT,
            ruled_by_membership_id=member,
            settled_at=RULED_AT if settled else None,
        )
    )
    await db.commit()
