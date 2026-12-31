"""Runs in which only a few things matter to whoever looks for the next item (#1483).

Every slot says who holds it and what was done in it, the way saving, submitting, taking back and
excluding leave them. The content is made up and holds no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from itertools import chain
from typing import Literal

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.annotator_work_rules import ShareKey
from app.modules.task.models import (
    AnnotationRecord,
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskRunCycle,
    TaskRunItem,
)
from app.modules.task.repository.slot_states import join_slot_state, slot_state
from app.modules.task.work_states import AnnotationRecordStatus
from tests.factories.tasks import add_membership
from tests.support.annotation_volume import LargeTask, add_large_task
from tests.support.annotation_work import made_up
from tests.support.large_records import WHEN, write_rows
from tests.support.trial_rounds import RoundRow, add_trial_round

__all__ = ["Made", "Share", "add_share", "add_shares_of_a_task", "as_before", "one_by_one"]

type Whose = Literal["mine", "other"] | None


@dataclass(frozen=True)
class Made:
    """One slot.

    Attributes:
        place: The place of its item in the run's list, from 1.
        whose: Who holds it now; ``None`` for nobody.
        done: The state of its record that counts; ``None`` without one.
        taken_back: Whether there is also a draft of somebody else that was abandoned.
        excluded: Whether it was excluded.
    """

    place: int
    whose: Whose = "mine"
    done: AnnotationRecordStatus | None = None
    taken_back: bool = False
    excluded: bool = False

    @property
    def is_left(self) -> bool:
        """Whether it is still to be submitted by the measured annotator."""
        return self.whose == "mine" and self.done != "submitted" and not self.excluded


@dataclass(frozen=True)
class Share:
    """The share that is looked at.

    Attributes:
        key: Whose it is and of which run.
        task_id: The task.
        items: The items of the run, in the order of its list.
        made: Its slots.
    """

    key: ShareKey
    task_id: uuid.UUID
    items: Sequence[uuid.UUID]
    made: Sequence[Made]


async def _write_run(
    db: AsyncSession,
    task: LargeTask,
    run: RoundRow,
    members: Mapping[str, uuid.UUID],
    items: Sequence[uuid.UUID],
    slots: Sequence[Made],
) -> Share:
    """Write the list of a run with its slots and what was done in them."""
    leader = (await db.get_one(Task, task.task_id)).created_by_user_id
    await write_rows(
        db,
        TaskRunItem,
        (
            {
                "task_run_id": run.run_id,
                "dataset_item_id": item,
                "task_run_cycle_id": run.cycle_id,
                "list_position": place,
            }
            for place, item in enumerate(items, start=1)
        ),
    )
    ids = [uuid.uuid4() for _ in slots]
    numbers: dict[int, int] = {}
    rows = []
    for slot_id, each in zip(ids, slots, strict=True):
        numbers[each.place] = numbers.get(each.place, 0) + 1
        rows.append(
            {
                "id": slot_id,
                "task_id": task.task_id,
                "task_run_id": run.run_id,
                "dataset_item_id": items[each.place - 1],
                "slot_no": numbers[each.place],
                "assignee_membership_id": None if each.whose is None else members[each.whose],
                "created_at": WHEN,
                "updated_at": WHEN,
            }
        )
    await write_rows(db, TaskAnnotationAssignment, iter(rows))
    records = [
        (slot_id, members[each.whose or "other"], each.done)
        for slot_id, each in zip(ids, slots, strict=True)
        if each.done is not None
    ] + [
        (slot_id, members["mine" if each.whose == "other" else "other"], "abandoned")
        for slot_id, each in zip(ids, slots, strict=True)
        if each.taken_back
    ]
    await write_rows(
        db,
        AnnotationRecord,
        (
            {
                "id": uuid.uuid4(),
                "task_id": task.task_id,
                "run_id": run.run_id,
                "assignment_id": slot_id,
                "author_membership_id": author,
                "answer_payload": made_up("made up"),
                "version": 1,
                "status": status,
                "saved_at": WHEN,
                "submitted_at": WHEN if status == "submitted" else None,
                "abandoned_at": WHEN if status == "abandoned" else None,
            }
            for slot_id, author, status in records
        ),
    )
    await write_rows(
        db,
        TaskAnnotationExclusion,
        (
            {
                "id": uuid.uuid4(),
                "assignment_id": slot_id,
                "excluded_by_user_id": leader,
                "excluded_at": WHEN,
                "reason": "made up",
            }
            for slot_id, each in zip(ids, slots, strict=True)
            if each.excluded
        ),
    )
    await db.commit()
    return Share(ShareKey(task.member_id, run.run_id), task.task_id, items, slots)


async def add_share(
    db: AsyncSession, user_id: uuid.UUID, other_id: uuid.UUID, items: int, made: Iterable[Made]
) -> Share:
    """Write and commit a task with a published dry run that has these slots.

    Args:
        db: The session; committed.
        user_id: The account of the measured annotator.
        other_id: The account of the other one.
        items: How many items the run has.
        made: The slots; those of one item are numbered in this order.
    """
    task = await add_large_task(db, user_id, items=items, text="made up", searchable=False)
    other = (await add_membership(db, task_id=task.task_id, user_id=other_id)).id
    run = await add_trial_round(db, task.task_id, holders=())
    members = {"mine": task.member_id, "other": other}
    return await _write_run(db, task, run, members, task.items, tuple(made))


async def add_shares_of_a_task(
    db: AsyncSession,
    user_id: uuid.UUID,
    other_id: uuid.UUID,
    items: int,
    made: Sequence[Iterable[Made]],
) -> list[Share]:
    """Write and commit three runs of one task, which the same two annotators share.

    The first one has all items and is of a cycle that was sent back to draft. The next cycle draws
    them again from the same dataset, in another order: the second half for a round that has ended
    since and the first half for the round after it.

    Args:
        db: The session; committed.
        user_id: The account of the measured annotator.
        other_id: The account of the other one.
        items: How many items the dataset has; an even number.
        made: The slots of the three runs in this order; the first has ``items`` places and each of
            the others half of them.
    """
    task = await add_large_task(db, user_id, items=items, text="made up", searchable=False)
    other = (await add_membership(db, task_id=task.task_id, user_id=other_id)).id
    members = {"mine": task.member_id, "other": other}
    half, shares = items // 2, []
    lists = (task.items, task.items[half:][::-1], task.items[:half][::-1])
    for number, (listed, slots) in enumerate(zip(lists, made, strict=True)):
        run = await add_trial_round(db, task.task_id, ended=number < 2, holders=())
        shares.append(await _write_run(db, task, run, members, listed, tuple(slots)))
        if number == 0:
            row = await db.get_one(Task, task.task_id, populate_existing=True)
            row.current_run_cycle_id = None
            await db.execute(
                update(TaskRunCycle)
                .where(TaskRunCycle.id == run.cycle_id)
                .values(closed_at=WHEN, close_reason="rejected")
            )
            await db.commit()
    return shares


def one_by_one(share: Share, after: int) -> uuid.UUID | None:
    """Return the next item by going on place by place and then from the start, without SQL."""
    left = {each.place for each in share.made if each.is_left}
    for place in chain(range(after + 1, len(share.items) + 1), range(1, after)):
        if place in left:
            return share.items[place - 1]
    return None


async def as_before(db: AsyncSession, share: ShareKey, after_item: uuid.UUID) -> uuid.UUID | None:
    """Return the next item by the queries that were used before #1483, word for word.

    They are the yardstick: whatever is found now has to be what these find. They are slow without
    statistics, so only small runs are asked.
    """
    slot = TaskAnnotationAssignment
    here = await db.scalar(
        select(TaskRunItem.list_position).where(
            TaskRunItem.task_run_id == share.run_id, TaskRunItem.dataset_item_id == after_item
        )
    )
    left = (
        join_slot_state(
            select(slot.dataset_item_id)
            .select_from(slot)
            .join(
                TaskRunItem,
                (TaskRunItem.task_run_id == slot.task_run_id)
                & (TaskRunItem.dataset_item_id == slot.dataset_item_id),
            )
        )
        .where(
            slot.task_run_id.in_({share.run_id}),
            slot.assignee_membership_id.in_({share.membership_id}),
            TaskAnnotationExclusion.id.is_(None),
            slot_state().in_(("draft", "pending")),
        )
        .order_by(TaskRunItem.list_position)
        .limit(1)
    )
    following: uuid.UUID | None = await db.scalar(left.where(TaskRunItem.list_position > here))
    if following is not None:
        return following
    wrapped: uuid.UUID | None = await db.scalar(left.where(TaskRunItem.list_position < here))
    return wrapped
