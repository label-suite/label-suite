"""A very large run that many annotators share evenly, for measuring how the next item is found
(#1483; next-item-lookup, clarification Q2).

The items are dealt out one after the other, so whoever is the first has the places 1, 51, 101 and
so on among fifty. Of three of them only some is submitted, each in one of the ways that matter;
everybody else has submitted everything. Nothing here is a ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Callable

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import AccountSession
from app.modules.task.models import TaskAnnotationAssignment, TaskRun, TaskRunItem
from app.modules.task.work_states import AnnotationRecordStatus
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.annotation_volume import add_large_task
from tests.support.large_records import WHEN, add_large_records, write_rows
from tests.support.trial_rounds import add_trial_round
from tests.support.volume_cases import Case

__all__ = ["add_shared_run", "is_done", "load_shared"]


def is_done(place: int, items: int, people: int) -> bool:
    """Return whether the item at a place, from 1, is submitted.

    Of the first annotator only the last item is left; the second one has begun with his first and
    done nothing else; the third one has done the first half. The first item of each is submitted,
    because that is the one that is sent again to measure what comes after it.
    """
    whose, nth = (place - 1) % people, (place - 1) // people
    own = items // people
    if whose == 0:
        return nth < own - 1
    if whose == 1:
        return nth == 0
    return whose > 2 or nth < own // 2


def _done(items: int, people: int) -> Callable[[int], AnnotationRecordStatus | None]:
    return lambda place: "submitted" if is_done(place, items, people) else None


async def add_shared_run(
    db: AsyncSession, user_id: uuid.UUID, *, items: int, people: int
) -> tuple[uuid.UUID, uuid.UUID]:
    """Write and commit a dry run that ``people`` share, ``user_id`` as the first of them.

    Args:
        db: The session; committed.
        user_id: The first annotator.
        items: How many items the run has; each of them has as many as the others.
        people: How many share them, three at least.

    Returns:
        The task and the run.
    """
    assert people >= 3 and items % people == 0
    task = await add_large_task(db, user_id, items=items, searchable=False)
    holders = [task.member_id]
    for _ in range(people - 1):
        email = f"{uuid.uuid4().hex}@example.com"
        other = (await add_user(db, email=email, plain=None)).id
        holders.append((await add_membership(db, task_id=task.task_id, user_id=other)).id)
        # The history says in which session something was submitted, so there has to be one.
        db.add(AccountSession(id=uuid.uuid4(), user_id=other, started_at=WHEN, last_seen_at=WHEN))
    run = await add_trial_round(db, task.task_id, holders=())
    places = list(enumerate(task.items, start=1))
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
            for place, item in places
        ),
    )
    await db.execute(update(TaskRun).where(TaskRun.id == run.run_id).values(item_count=items))
    await write_rows(
        db,
        TaskAnnotationAssignment,
        (
            {
                "id": uuid.uuid4(),
                "task_id": task.task_id,
                "task_run_id": run.run_id,
                "dataset_item_id": item,
                "slot_no": 1,
                "assignee_membership_id": holders[(place - 1) % people],
                "created_at": WHEN,
                "updated_at": WHEN,
            }
            for place, item in places
        ),
    )
    await db.commit()
    await add_large_records(db, run.run_id, _done(items, people))
    return task.task_id, run.run_id


async def load_shared(db: AsyncSession, case: Case, user_id: uuid.UUID) -> list[str]:
    """Write a case of ``volume_cases`` with ``people`` and return its task."""
    task_id, _ = await add_shared_run(db, user_id, items=case.items, people=case.people)
    return [str(task_id)]
