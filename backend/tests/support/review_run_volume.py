"""An official run that many annotators have submitted and many reviewers share (#1228, D9).

For the plans of ``test_review_volume.py`` and for ``annotation_volume.py``, which loads it to be
measured. Each item has one slot. The rows are written in bulk the way submitting and, for units
that are settled or in dispute, sending a review leave them. The content is made up and holds no
ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewUnit,
    Task,
    TaskAnnotationAssignment,
    TaskReviewerRosterMember,
    TaskRun,
    TaskRunItem,
)
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.annotation_volume import add_large_task
from tests.support.large_records import LARGE_ANSWER, WHEN, write_rows
from tests.support.trial_rounds import add_official_run, add_trial_round

__all__ = ["ANNOTATORS", "LargeReview", "add_large_review"]

ANNOTATORS = 40


@dataclass(frozen=True)
class LargeReview:
    """What was written.

    Attributes:
        task_id: The task.
        run_id: Its official run.
        reviewer: The membership of the measured reviewer.
        unit_id: The unit to open: the last one that is assigned to him, or the last one that is
            in dispute and somebody else's when he arbitrates.
        item_id: The item of that unit.
        annotator: The membership of its annotator.
    """

    task_id: uuid.UUID
    run_id: uuid.UUID
    reviewer: uuid.UUID
    unit_id: uuid.UUID
    item_id: uuid.UUID
    annotator: uuid.UUID

    @property
    def last(self) -> tuple[uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID]:
        """What the measuring script takes, in its order."""
        return self.task_id, self.unit_id, self.item_id, self.annotator


@dataclass(frozen=True)
class _Unit:
    slot: uuid.UUID
    item: uuid.UUID
    annotator: uuid.UUID
    reviewer: uuid.UUID
    reviewed_at: datetime | None
    settled_at: datetime | None


async def _people(
    db: AsyncSession, task_id: uuid.UUID, writer: uuid.UUID, user_id: uuid.UUID, reviewers: int
) -> tuple[list[uuid.UUID], list[uuid.UUID]]:
    """Return the annotators, ``writer`` first, and the reviewers, ``user_id`` last."""

    async def add(name: str) -> uuid.UUID:
        email = f"{uuid.uuid4().hex}@example.com"
        return (await add_user(db, email=email, name=name, plain=None)).id

    annotators = [writer]
    for number in range(1, ANNOTATORS):
        user = await add(f"Annotator {number}")
        annotators.append((await add_membership(db, task_id=task_id, user_id=user)).id)
    found = []
    for number in range(reviewers):
        user = user_id if number == reviewers - 1 else await add(f"Reviewer {number}")
        member = await add_membership(db, task_id=task_id, user_id=user, task_role="reviewer")
        found.append(member.id)
    return annotators, found


def _reviewed(place: int, settled: int, disputed: int) -> tuple[datetime | None, datetime | None]:
    """Return when the unit at a place, from 0, was reviewed and when it was settled."""
    if place < settled:
        return WHEN + timedelta(hours=1), WHEN + timedelta(hours=1)
    return (WHEN + timedelta(hours=1), None) if place < settled + disputed else (None, None)


async def add_large_review(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    items: int,
    reviewers: int,
    settled: int = 0,
    disputed: int = 0,
) -> LargeReview:
    """Write and commit a run of ``items`` submitted items that ``reviewers`` share in turn.

    Args:
        db: The session; committed.
        user_id: The measured account, which becomes the last reviewer.
        items: How many items the run has; at least 10.
        reviewers: How many reviewers there are, all on the roster.
        settled: How many units, from the first, are finalized.
        disputed: How many after those are in dispute; with any, the measured one arbitrates.
    """
    first = await add_user(db, email=f"{uuid.uuid4().hex}@example.com", name="Annotator 0")
    task = await add_large_task(db, first.id, items=items)
    annotators, team = await _people(db, task.task_id, task.member_id, user_id, reviewers)
    db.add_all(
        TaskReviewerRosterMember(
            task_id=task.task_id,
            reviewer_membership_id=member,
            can_arbitrate=disputed > 0 and member == team[-1],
            sort_order=place,
        )
        for place, member in enumerate(team)
    )
    ended = await add_trial_round(db, task.task_id, ended=True, holders=())
    run = await add_official_run(db, task.task_id, round_id=ended.round_id, holders=())
    await db.execute(
        update(Task).where(Task.id == task.task_id).values(status="official_run_in_progress")
    )
    await db.execute(update(TaskRun).where(TaskRun.id == run.run_id).values(item_count=items))
    units = [
        _Unit(
            uuid.uuid4(),
            item,
            annotators[place % len(annotators)],
            team[place % len(team)],
            *_reviewed(place, settled, disputed),
        )
        for place, item in enumerate(task.items)
    ]
    await _write(db, task.task_id, run.run_id, run.cycle_id, units)
    theirs = [each for each in units if each.reviewed_at and not each.settled_at]
    mine = [each for each in units if each.reviewer == team[-1] and not each.reviewed_at]
    last = [each for each in theirs if each.reviewer != team[-1]][-1] if disputed else mine[-1]
    return LargeReview(task.task_id, run.run_id, team[-1], last.slot, last.item, last.annotator)


async def _write(
    db: AsyncSession,
    task_id: uuid.UUID,
    run_id: uuid.UUID,
    cycle_id: uuid.UUID,
    units: list[_Unit],
) -> None:
    """Write the list, the slots, the records and the units, in the order their keys need."""
    own = {"task_id": task_id, "run_id": run_id}

    def listed() -> Iterator[dict[str, Any]]:
        for position, each in enumerate(units, start=1):
            yield {
                "task_run_id": run_id,
                "dataset_item_id": each.item,
                "task_run_cycle_id": cycle_id,
                "list_position": position,
            }

    def slots() -> Iterator[dict[str, Any]]:
        for each in units:
            yield {
                "id": each.slot,
                "task_id": task_id,
                "task_run_id": run_id,
                "dataset_item_id": each.item,
                "slot_no": 1,
                "assignee_membership_id": each.annotator,
                "created_at": WHEN,
                "updated_at": WHEN,
            }

    def records() -> Iterator[dict[str, Any]]:
        for each in units:
            yield own | {
                "id": uuid.uuid4(),
                "assignment_id": each.slot,
                "author_membership_id": each.annotator,
                "answer_payload": LARGE_ANSWER,
                "version": 1,
                "status": "submitted",
                "saved_at": WHEN,
                "submitted_at": WHEN,
            }

    def reviews() -> Iterator[dict[str, Any]]:
        for each in units:
            yield own | {
                "assignment_id": each.slot,
                "dataset_item_id": each.item,
                "reviewer_membership_id": each.reviewer,
                "review_version": 0 if each.reviewed_at is None else 1,
                "reviewed_at": each.reviewed_at,
                "settled_at": each.settled_at,
            }

    for model, rows in (
        (TaskRunItem, listed()),
        (TaskAnnotationAssignment, slots()),
        (AnnotationRecord, records()),
        (AnnotationReviewUnit, reviews()),
    ):
        await write_rows(db, model, rows)
        await db.commit()
