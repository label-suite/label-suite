"""Very many items and assignments, and very large ones, for counting statements and measuring
reads (#773 design D6, #1279 design D9).

Inside a container of the measured stack it is also a command, which loads one of ``CASES`` for an
existing account as it is right after publishing and prints the tasks, for a case with a share of
its own or large contents followed by the items to open:
``python -m tests.support.annotation_volume <case> <email>``. The same with ``records`` in place
of the case lets everybody work on every run nobody has worked on yet.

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
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass
from typing import Any

from sqlalchemy import insert, select, update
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
from tests.factories.tasks import DEFAULT_CONFIG, add_membership, add_task
from tests.support.frozen_settings import default_fragments
from tests.support.large_contents import (
    LINKS,
    RELATIONS,
    TALK_THREAD,
    dialogue_contents,
    facts_of,
    large_contents,
    triples_content,
)
from tests.support.large_records import WHEN, add_large_records, all_but, write_rows
from tests.support.large_rulings import Rulings
from tests.support.public_items import store_public_text
from tests.support.search_texts import prepare_search_texts
from tests.support.trial_rounds import add_official_run, add_trial_round
from tests.support.volume_cases import CASES, Case

__all__ = [
    "LargeTask",
    "add_large_run",
    "add_large_task",
    "is_own",
    "load_review",
]

_DIGEST = "0" * 64
_EVERY = 100
"""How many items there are to each one of a share of its own."""
_TEXT = "made-up text " * 20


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


def is_own(place: int, every: int = _EVERY) -> bool:
    """Whether a share of one in ``every`` has the item at ``place``, from 0.

    Which one of each ``every`` moves on, so that the share is worked on like the whole run.
    """
    return place % every == place // every % 10


@dataclass(frozen=True)
class _Slots:
    """Every slot of a run, made anew on each pass: 600,000 of them do not fit in 1 GB twice.

    The identifiers are spread like random ones, because an index is slower on those.
    """

    run_id: uuid.UUID
    items: Sequence[uuid.UUID]
    holders: Sequence[uuid.UUID]
    stand_in: uuid.UUID | None = None
    """Who holds the first slot of the items that ``is_own`` leaves out; ``None`` for nobody."""
    every: int = _EVERY

    def __iter__(self) -> Iterator[tuple[uuid.UUID, uuid.UUID, int, uuid.UUID]]:
        for place, item in enumerate(self.items):
            first = self.holders[0]
            if self.stand_in is not None and not is_own(place, self.every):
                first = self.stand_in
            for number, holder in enumerate((first, *self.holders[1:]), start=1):
                digest = hashlib.sha256(self.run_id.bytes + item.bytes + bytes([number])).digest()
                yield uuid.UUID(bytes=digest[:16], version=4), item, number, holder


async def _dataset(
    db: AsyncSession,
    user_id: uuid.UUID,
    items: Sequence[uuid.UUID],
    contents: Iterable[str],
    columns: Sequence[str],
    text: str = _TEXT,
) -> uuid.UUID:
    """Write one sealed version of one file with these items and public columns."""
    more: dict[str, Any] = {name: [] for name in columns if name == LINKS}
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
            imported_by_user_id=user_id,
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
                "public": list(columns),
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
            public_column_facts=facts_of(columns),
            created_at=WHEN,
        )
    )
    await write_rows(
        db,
        DatasetItem,
        (
            {
                "id": item,
                "dataset_import_batch_id": batch_id,
                "source_row_no": row,
                "public_payload": {"id": f"ITEM-{row}", "text": text, **more},
                "created_at": WHEN,
            }
            for row, item in enumerate(items, start=1)
        ),
    )
    for item, text in zip(items, contents, strict=False):
        await store_public_text(db, item, text)
    await db.execute(
        update(DatasetVersion)
        .where(DatasetVersion.id == version_id)
        .values(state="sealed", content_digest=_DIGEST, sealed_at=WHEN)
    )
    return version_id


async def add_large_task(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    items: int,
    contents: Iterable[str] = (),
    prefilled: bool = False,
    shown: bool = False,
    text: str = _TEXT,
    talks: bool = False,
    searchable: bool = True,
) -> LargeTask:
    """Write and commit a task of ``items`` items that ``user_id`` annotates.

    Args:
        db: The session; committed.
        user_id: The annotator.
        items: How many items it has.
        contents: The public halves of the first ones, as JSON; a short text for the others.
        prefilled: Whether every item has a list of triples its answers start with.
        shown: Whether those are a reference in the question and a declared source.
        text: The text of every item that ``contents`` does not give.
        talks: Whether its text is a dialogue whose turns are marked.
        searchable: Whether its search texts are prepared, as publishing does.
    """
    roles = {"text": "input"} | ({LINKS: "evidence" if shown else "output"} if prefilled else {})
    outputs = [RELATIONS] if prefilled else list(DEFAULT_CONFIG["outputs"])
    if talks:
        outputs = ["sequence_tagging"]
    task = await add_task(
        db,
        created_by=user_id,
        name="Large task",
        status="dry_run_in_progress",
        config={
            **DEFAULT_CONFIG,
            "outputs": outputs,
            "output_configs": default_fragments(*outputs),
            "field_role_map": roles,
            **({"prefill_fields": {RELATIONS: LINKS}} if shown else {}),
            **({"thread_field_map": TALK_THREAD} if talks else {}),
        },
    )
    member = await add_membership(db, task_id=task.id, user_id=user_id)
    ids = [uuid.uuid4() for _ in range(items)]
    columns = ["id", "text", *([LINKS] if prefilled else [])]
    version_id = await _dataset(db, user_id, ids, contents, columns, text)
    await db.execute(update(Task).where(Task.id == task.id).values(dataset_version_id=version_id))
    await db.commit()
    if searchable:
        await prepare_search_texts(db, task.id)
    return LargeTask(task.id, member.id, ids)


async def add_large_run(
    db: AsyncSession,
    task: LargeTask,
    *,
    per_item: int,
    official: bool = False,
    others: Sequence[uuid.UUID] = (),
    mine: int | None = None,
    records: bool = True,
) -> uuid.UUID:
    """Publish every item of a large task; the measured annotator holds one slot of each.

    Args:
        db: The session; committed.
        task: The task.
        per_item: How many slots each item has.
        official: Whether it is the official run, after a dry run of its own; the task moves on.
        others: The accounts who hold the other slots; ``per_item - 1`` of them, and one more
            with ``mine``.
        mine: How many items the measured annotator holds instead, spread evenly; the
            last of ``others`` holds those slots.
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
    stand_in, every = None, _EVERY
    if mine is not None:
        every, rest = divmod(len(task.items), mine)
        assert every >= 10 and rest == 0
        stand_in = (await add_membership(db, task_id=task.task_id, user_id=others[-1])).id
    await write_rows(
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
    slots = _Slots(row.run_id, task.items, holders, stand_in, every)
    await write_rows(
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


def _contents_of(case: Case) -> Iterable[str]:
    """Return the public halves the first items of a case have."""
    if case.large:
        return large_contents()
    if case.talks:
        return dialogue_contents()
    return (triples_content(),) if case.prefilled else ()


async def load_review(db: AsyncSession, case: Case, user_id: uuid.UUID) -> list[str]:
    """Write a case of reviews; return what the script takes of it."""
    # That module uses this one.
    from tests.support.review_run_volume import add_large_review

    if case.elsewhere:
        other = await add_user(db, email="elsewhere@example.com", plain=None)
        items = case.elsewhere // 3
        await add_large_review(
            db,
            other.id,
            items=items,
            reviewers=1,
            per_item=3,
            trial=True,
            open_items=items,
            excluded=items,
        )
    if case.ruled_elsewhere:
        other, many = (
            await add_user(db, email="ruled@example.com", plain=None),
            case.ruled_elsewhere,
        )
        all_of_them = Rulings(settled=many)
        await add_large_review(
            db, other.id, items=many, reviewers=10, settled=many, rulings=all_of_them
        )
    review = await add_large_review(
        db,
        user_id,
        items=case.items,
        reviewers=case.reviewers,
        settled=case.settled,
        disputed=case.disputed,
        per_item=case.per_item,
        trial=case.trial or case.per_item > 1,
        left=case.left,
        large=case.large_answers,
        open_items=case.open_items,
        excluded=case.excluded,
        rulings=case.rulings,
    )
    if case.leads:
        await add_membership(
            db, task_id=review.task_id, user_id=user_id, task_role="project_leader"
        )
        await db.commit()
    return [str(each) for each in (*review.last, *review.many)]


async def _load(case: Case | None, email: str) -> list[str]:
    """Write a case for the account with ``email``, or the records of what is there already."""
    engine = create_engine(DatabaseSettings())
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            if case is None:
                worked_on = select(AnnotationRecord.id).where(AnnotationRecord.run_id == TaskRun.id)
                untouched = select(TaskRun.id).where(~worked_on.exists())
                for run_id in (await db.scalars(untouched)).all():
                    await add_large_records(db, run_id)
                return []
            user_id = await db.scalar(select(User.id).where(User.email == email))
            assert user_id is not None
            if case.reviewers:
                return await load_review(db, case, user_id)
            others = [
                (await add_user(db, email=f"other-{number}@example.com", plain=None)).id
                for number in range(1, case.per_item + (case.mine is not None))
            ]
            made: list[str] = []
            for _ in range(case.tasks):
                task = await add_large_task(
                    db,
                    user_id,
                    items=case.items,
                    contents=_contents_of(case),
                    prefilled=case.prefilled,
                    shown=case.shown,
                    talks=case.talks,
                )
                run_id = await add_large_run(
                    db,
                    task,
                    per_item=case.per_item,
                    official=case.official,
                    others=others,
                    mine=case.mine,
                    records=False,
                )
                if case.submitted:
                    await add_large_records(db, run_id, all_but(case.items))
                made.append(str(task.task_id))
                if case.mine is not None:
                    own = [item for place, item in enumerate(task.items) if is_own(place)]
                    made.append(str(own[-1]))
                if case.large or case.prefilled or case.talks:
                    made += [str(item) for item in task.items[:4]]
            return made
    finally:
        await engine.dispose()


if __name__ == "__main__":
    print(json.dumps(asyncio.run(_load(CASES.get(sys.argv[1]), sys.argv[2]))))
