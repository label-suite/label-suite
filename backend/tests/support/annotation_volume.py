"""Very many items and assignments, for counting statements and measuring reads (#773 design D6).

Inside a container of the measured stack it is also a command, which loads one of ``CASES`` for an
existing account as it is right after publishing and prints the tasks:
``python -m tests.support.annotation_volume <case> <email>``. The same with ``records`` in place
of the case lets everybody work on every run there is.

A source file of 200,000 records takes minutes to import and publish, and neither is what these
tests are about, so the rows are written in bulk the way both leave them: every item has a public
``id`` and a text, every slot an assignee, and half of them a record. The content is made up and
holds no ground-truth answer (Hard Rule 6).
"""

import asyncio
import hashlib
import json
import sys
import uuid
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import and_, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import DatabaseSettings
from app.core.db import create_engine
from app.modules.account.models import User
from app.modules.dataset.models import Dataset, DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.task.models import (
    AnnotationRecord,
    Task,
    TaskAnnotationAssignment,
    TaskRun,
    TaskRunItem,
)
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.trial_rounds import add_official_run, add_trial_round

__all__ = ["CASES", "Case", "LargeTask", "add_large_records", "add_large_run", "add_large_task"]

WHEN = datetime(2026, 12, 22, 9, 0, tzinfo=UTC)
_DIGEST = "0" * 64
_CHUNK = 10_000
_ANSWER = {"outputs": [{"value": "made up " * 70}]}
"""An answer of about 600 bytes, so that a read that touches it shows."""


@dataclass(frozen=True)
class LargeTask:
    """A task with a sealed dataset, not published yet.

    Attributes:
        task_id: The task.
        member_id: The membership of the annotator the reads are measured as.
        items: Its dataset items, in source order.
    """

    task_id: uuid.UUID
    member_id: uuid.UUID
    items: Sequence[uuid.UUID]


def _chunks(rows: Iterator[dict[str, Any]]) -> Iterator[list[dict[str, Any]]]:
    chunk: list[dict[str, Any]] = []
    for row in rows:
        chunk.append(row)
        if len(chunk) == _CHUNK:
            yield chunk
            chunk = []
    if chunk:
        yield chunk


@dataclass(frozen=True)
class _Slots:
    """Every slot of a run, made anew on each pass: 600,000 of them do not fit in 1 GB twice.

    The identifiers are spread like random ones, because an index is slower on those.
    """

    run_id: uuid.UUID
    items: Sequence[uuid.UUID]
    holders: Sequence[uuid.UUID]

    def __iter__(self) -> Iterator[tuple[uuid.UUID, uuid.UUID, int, uuid.UUID]]:
        for item in self.items:
            for number, holder in enumerate(self.holders, start=1):
                digest = hashlib.sha256(self.run_id.bytes + item.bytes + bytes([number])).digest()
                yield uuid.UUID(bytes=digest[:16], version=4), item, number, holder


async def _write(db: AsyncSession, model: Any, rows: Iterator[dict[str, Any]]) -> None:
    connection = await db.connection()
    for chunk in _chunks(rows):
        await connection.execute(insert(model.__table__), chunk)


async def _dataset(db: AsyncSession, user_id: uuid.UUID, items: Sequence[uuid.UUID]) -> uuid.UUID:
    """Write one sealed version of one file with these items."""
    dataset_id, version_id, batch_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    await db.execute(
        insert(Dataset).values(id=dataset_id, created_by_user_id=user_id, created_at=WHEN)
    )
    await db.execute(
        insert(DatasetVersion).values(
            id=version_id,
            dataset_id=dataset_id,
            version_no=1,
            state="draft",
            digest_salt="a" * 64,
            created_at=WHEN,
        )
    )
    await db.execute(
        insert(DatasetImportBatch).values(
            id=batch_id,
            dataset_version_id=version_id,
            source_ordinal=1,
            source_name="made-up.json",
            source_byte_size=64,
            source_digest=_DIGEST,
            source_digest_salt="a" * 64,
            source_ref="dataset-source/made-up",
            record_path="$",
            preprocessing_version="1",
            item_count=len(items),
            classification_manifest={
                "manifest_version": 1,
                "public": ["id", "text"],
                "answer": [],
                "split": None,
                "other": [],
                "moved_to_other": [],
            },
            content_digests={"public": _DIGEST, "protected": _DIGEST, "other": _DIGEST},
            review_outcome="no_sensitive_content",
            review_basis="The content is made up.",
            reviewed_by_user_id=user_id,
            reviewed_at=WHEN,
            missing_answer_count=0,
            missing_answer_rows=[],
            created_at=WHEN,
        )
    )
    await _write(
        db,
        DatasetItem,
        (
            {
                "id": item,
                "dataset_import_batch_id": batch_id,
                "source_row_no": row,
                "public_payload": {"id": f"ITEM-{row}", "text": "made-up text " * 20},
                "created_at": WHEN,
            }
            for row, item in enumerate(items, start=1)
        ),
    )
    await db.execute(
        update(DatasetVersion)
        .where(DatasetVersion.id == version_id)
        .values(state="sealed", content_digest=_DIGEST, sealed_at=WHEN)
    )
    return version_id


async def add_large_task(db: AsyncSession, user_id: uuid.UUID, *, items: int) -> LargeTask:
    """Write and commit a task of ``items`` items that ``user_id`` annotates."""
    task = await add_task(db, created_by=user_id, name="Large task", status="dry_run_in_progress")
    member = await add_membership(db, task_id=task.id, user_id=user_id)
    ids = [uuid.uuid4() for _ in range(items)]
    version_id = await _dataset(db, user_id, ids)
    await db.execute(update(Task).where(Task.id == task.id).values(dataset_version_id=version_id))
    await db.commit()
    return LargeTask(task.id, member.id, ids)


async def add_large_run(
    db: AsyncSession,
    task: LargeTask,
    *,
    per_item: int,
    official: bool = False,
    others: Sequence[uuid.UUID] = (),
    records: bool = True,
) -> uuid.UUID:
    """Publish every item of a large task; the measured annotator holds one slot of each.

    Args:
        db: The session; committed.
        task: The task.
        per_item: How many slots each item has.
        official: Whether it is the official run, after a dry run of its own; the task moves on.
        others: The accounts who hold the other slots; ``per_item - 1`` of them.
        records: Whether they have worked on it, see ``add_large_records``.

    Returns:
        The run.
    """
    row = await add_trial_round(db, task.task_id, ended=official, holders=())
    if official:
        row = await add_official_run(db, task.task_id, round_id=row.round_id, holders=())
        await db.execute(
            update(Task).where(Task.id == task.task_id).values(status="official_run_in_progress")
        )
    holders = [task.member_id]
    for user_id in others[: per_item - 1]:
        holders.append((await add_membership(db, task_id=task.task_id, user_id=user_id)).id)
    assert len(holders) == per_item
    await _write(
        db,
        TaskRunItem,
        (
            {
                "task_run_id": row.run_id,
                "dataset_item_id": item,
                "task_run_cycle_id": row.cycle_id,
                "list_position": position,
            }
            for position, item in enumerate(task.items, start=1)
        ),
    )
    await db.execute(
        update(TaskRun).where(TaskRun.id == row.run_id).values(item_count=len(task.items))
    )
    slots = _Slots(row.run_id, task.items, holders)
    await _write(
        db,
        TaskAnnotationAssignment,
        (
            {
                "id": slot,
                "task_id": task.task_id,
                "task_run_id": row.run_id,
                "dataset_item_id": item,
                "slot_no": number,
                "assignee_membership_id": holder,
                "created_at": WHEN,
                "updated_at": WHEN,
            }
            for slot, item, number, holder in slots
        ),
    )
    await db.commit()
    if records:
        await add_large_records(db, row.run_id)
    return row.run_id


async def add_large_records(db: AsyncSession, run_id: uuid.UUID) -> None:
    """Let everybody work on a run nobody touched yet, and commit.

    Of ten places in the list, four are submitted, one is a draft and five were not started.
    """
    slots = await db.execute(
        select(
            TaskAnnotationAssignment.id,
            TaskAnnotationAssignment.task_id,
            TaskAnnotationAssignment.assignee_membership_id,
            TaskRunItem.list_position,
        )
        .join(
            TaskRunItem,
            and_(
                TaskRunItem.task_run_id == TaskAnnotationAssignment.task_run_id,
                TaskRunItem.dataset_item_id == TaskAnnotationAssignment.dataset_item_id,
            ),
        )
        .where(TaskAnnotationAssignment.task_run_id == run_id)
    )
    touched = [row for row in slots if (row.list_position - 1) % 10 < 5]
    await _write(
        db,
        AnnotationRecord,
        (
            {
                "id": uuid.uuid4(),
                "task_id": task_id,
                "run_id": run_id,
                "assignment_id": slot,
                "author_membership_id": holder,
                "answer_payload": _ANSWER,
                "version": 1,
                "status": "submitted" if (position - 1) % 10 < 4 else "saved",
                "saved_at": WHEN,
                "submitted_at": WHEN if (position - 1) % 10 < 4 else None,
            }
            for slot, task_id, holder, position in touched
        ),
    )
    await db.commit()


@dataclass(frozen=True)
class Case:
    """One amount of data to measure (system-design §資料量).

    Attributes:
        tasks: How many tasks there are.
        items: How many items each has.
        per_item: How many annotators share each item; the measured one is always among them.
        official: Whether the stage is the official run.
    """

    tasks: int
    items: int
    per_item: int
    official: bool = False


CASES = {
    "official": Case(tasks=1, items=200_000, per_item=1, official=True),
    "trial": Case(tasks=1, items=200_000, per_item=3),
    "tasks": Case(tasks=100, items=2_000, per_item=3),
}
"""The names are the ones ``scripts/measure-annotation-reads.mjs`` asks for."""


async def _load(case: Case | None, email: str) -> list[str]:
    """Write a case for the account with ``email``, or the records of what is there already."""
    engine = create_engine(DatabaseSettings())
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            if case is None:
                for run_id in (await db.scalars(select(TaskRun.id))).all():
                    await add_large_records(db, run_id)
                return []
            user_id = await db.scalar(select(User.id).where(User.email == email))
            assert user_id is not None
            others = [
                (await add_user(db, email=f"other-{number}@example.com", plain=None)).id
                for number in range(1, case.per_item)
            ]
            made: list[str] = []
            for _ in range(case.tasks):
                task = await add_large_task(db, user_id, items=case.items)
                await add_large_run(
                    db,
                    task,
                    per_item=case.per_item,
                    official=case.official,
                    others=others,
                    records=False,
                )
                made.append(str(task.task_id))
            return made
    finally:
        await engine.dispose()


if __name__ == "__main__":
    print(json.dumps(asyncio.run(_load(CASES.get(sys.argv[1]), sys.argv[2]))))
