"""A finished trial round of any size, for measuring how the agreement is computed (#1419).

``add_iaa_volume`` writes the round, its slots and one submitted answer for each straight to the
tables. The answers are such as ``check_answer_payload`` accepts, made up, and hold no
ground-truth answer (Hard Rule 6). The same numbers give the same answers. Rows are made while
they are written, so 1,000,000 of them never stand in memory together. Everyone starts from the
same answer to an item and changes some of it, as people do.

For the measuring itself, with the database settings of the environment::

    uv run python -m tests.support.iaa_volume sequence_tagging --items 10000 --per-item 5
"""

import argparse
import asyncio
import json
import random
import uuid
from collections.abc import Iterator, Sequence
from dataclasses import asdict, dataclass
from functools import cache
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import DatabaseSettings
from app.core.db import create_engine
from app.modules.account.models import User
from app.modules.task.models import (
    AnnotationRecord,
    Task,
    TaskAnnotationAssignment,
    TaskConfigVersion,
    TaskMembership,
    TaskRun,
    TaskRunItem,
)
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from tests.factories.accounts import add_user
from tests.support.annotation_volume import add_large_task
from tests.support.frozen_settings import default_fragments
from tests.support.large_records import WHEN, write_rows
from tests.support.trial_rounds import add_trial_round

__all__ = ["IaaVolume", "WrittenRound", "add_iaa_volume"]

_VARIANTS = 199
"""How many different first answers there are; an item takes one by its place."""


@dataclass(frozen=True)
class IaaVolume:
    """The size of a round.

    Attributes:
        output_type: The one output type of the task.
        items: How many items the round has.
        per_item: How many annotators answer each item.
        annotators: How many there are; each item gets some of them.
        marks: How many labels, spans, relations or dimensions an answer has. An output type
            that takes one label or has one dimension has one.
        characters: How long the text of an item is.
        labels: How many labels or types there are to choose from.
    """

    output_type: str
    items: int
    per_item: int = 5
    annotators: int = 5
    marks: int = 20
    characters: int = 2_000
    labels: int = 5


@dataclass(frozen=True)
class WrittenRound:
    """Where the round is."""

    task_id: uuid.UUID
    round_id: uuid.UUID
    run_id: uuid.UUID
    config_version_id: uuid.UUID


def _fragment(volume: IaaVolume) -> dict[str, Any]:
    """Return the settings of the output type with the asked labels and dimensions."""
    key = volume.output_type
    fragment: dict[str, Any] = default_fragments(key)[key]
    names = [f"L{number}" for number in range(volume.labels)]
    for field in OUTPUT_SETTINGS_CATALOG.declaration(key).fields:
        if field.kind == "label_list":
            fragment[field.key] = [{"name": name, "color": "#10B981"} for name in names]
        elif field.kind == "label_tree":
            fragment[field.key] = [
                {"id": name, "name": name, "color": None, "children": []} for name in names
            ]
        elif field.kind == "tag_list":
            fragment[field.key] = names
        elif field.kind == "dimension_list":
            fragment[field.key] = [
                {"name": f"D{number}", "min": 1, "max": 5, "step": 0.5}
                for number in range(volume.marks)
            ]
    return fragment


def _places(volume: IaaVolume, dice: random.Random, first: random.Random) -> Iterator[Any]:
    """Yield places in the text that do not overlap; ``dice`` moves some a character on."""
    room = volume.characters // volume.marks
    for number in range(volume.marks):
        start = number * room + first.randrange(max(room // 3, 1))
        end = start + 1 + first.randrange(max(room // 3, 1))
        if dice.random() < 0.2 and end < (number + 1) * room:
            end += 1
        yield {"text": "x" * (end - start), "start": start, "end": end}


def _value(volume: IaaVolume, dice: random.Random, first: random.Random) -> dict[str, Any]:
    """Return an answer: what ``first`` gives everybody, changed here and there by ``dice``."""
    answer = OUTPUT_TYPE_CATALOG.answer_format(volume.output_type)

    def label() -> str:
        usual = first.randrange(volume.labels)
        return f"L{dice.randrange(volume.labels) if dice.random() < 0.2 else usual}"

    if answer.presentation == "labels":
        count = min(answer.max_paths or volume.marks, volume.labels)
        chosen = first.sample(range(volume.labels), count)
        if dice.random() < 0.3:
            chosen = [dice.randrange(volume.labels), *chosen[1:]]
        return {"paths": [[f"L{number}"] for number in dict.fromkeys(chosen)]}
    if answer.presentation == "scores":
        names = _dimensions(volume)
        usual = [first.randrange(1, 9) for _ in names]
        return {
            "scores": [
                {"dimension": name, "value": (score + dice.randrange(3)) / 2}
                for name, score in zip(names, usual, strict=True)
            ]
        }
    if answer.presentation == "spans":
        return {"spans": [{"label": label(), **place} for place in _places(volume, dice, first)]}
    return {
        "triples": [
            {
                "subject": {"label": "target", **place},
                "relation": place,
                "object": {"label": "aspect", **place},
                "type": label(),
            }
            for place in _places(volume, dice, first)
        ]
    }


def _dimensions(volume: IaaVolume) -> list[str]:
    fragment = _fragment(volume)
    for field in OUTPUT_SETTINGS_CATALOG.declaration(volume.output_type).fields:
        if field.kind == "dimension":
            return [fragment[field.constraints["dimensionKeys"]["name"]]]
    return [f"D{number}" for number in range(volume.marks)]


@cache
def _answer(volume: IaaVolume, variant: int, changes: int) -> dict[str, Any]:
    first = random.Random(f"{variant}")  # noqa: S311
    dice = random.Random(f"{variant} {changes}")  # noqa: S311
    output = {
        "kind": volume.output_type,
        "value": _value(volume, dice, first),
        "bypassed": False,
        "bypass_reason": "",
    }
    return {"outputs": [output]}


@dataclass(frozen=True)
class _Slots:
    """Every slot with its answer, made anew on each pass."""

    volume: IaaVolume
    run_id: uuid.UUID
    items: Sequence[uuid.UUID]
    members: Sequence[uuid.UUID]

    def __iter__(self) -> Iterator[tuple[uuid.UUID, uuid.UUID, int, uuid.UUID, dict[str, Any]]]:
        for place, item in enumerate(self.items):
            draw = random.Random(place)  # noqa: S311
            chosen = draw.sample(range(len(self.members)), self.volume.per_item)
            for number, person in enumerate(chosen, start=1):
                slot = uuid.uuid5(self.run_id, f"{place} {number}")
                answer = _answer(self.volume, place % _VARIANTS, person % 10)
                yield slot, item, number, self.members[person], answer


async def _settings(db: AsyncSession, task_id: uuid.UUID, volume: IaaVolume) -> uuid.UUID:
    task = await db.get_one(Task, task_id)
    version = await db.get_one(TaskConfigVersion, task.current_config_version_id)
    version.config_payload = {
        **version.config_payload,
        "outputs": [volume.output_type],
        "output_configs": {volume.output_type: _fragment(volume)},
    }
    await db.commit()
    return version.id


async def _members(db: AsyncSession, task_id: uuid.UUID, count: int) -> list[uuid.UUID]:
    """Add annotators; the one the task was made with is the first."""
    found = list(
        await db.scalars(select(TaskMembership.id).where(TaskMembership.task_id == task_id))
    )
    batch = uuid.uuid4().hex
    people = [
        User(
            id=uuid.uuid4(),
            email=f"{batch}-{number}@example.com",
            name="Made up",
            role="user",
            is_active=True,
        )
        for number in range(count - len(found))
    ]
    db.add_all(people)
    await db.flush()
    members = [
        TaskMembership(
            id=uuid.uuid4(),
            task_id=task_id,
            user_id=person.id,
            task_role="annotator",
            membership_status="active",
            created_at=WHEN,
            updated_at=WHEN,
        )
        for person in people
    ]
    db.add_all(members)
    await db.commit()
    return [*found, *(member.id for member in members)]


async def add_iaa_volume(db: AsyncSession, volume: IaaVolume) -> WrittenRound:
    """Write and commit a task with one ended trial round in which every item is answered.

    Args:
        db: The session; committed.
        volume: How much there is.

    Returns:
        Where the round is; nothing has computed it yet.
    """
    creator = await add_user(db, email=f"{uuid.uuid4().hex}@example.com", plain=None)
    text = ("made-up text " * (volume.characters // 13 + 1))[: volume.characters]
    task = await add_large_task(db, creator.id, items=volume.items, text=text)
    config_version_id = await _settings(db, task.task_id, volume)
    row = await add_trial_round(
        db,
        task.task_id,
        item_count=volume.items,
        per_item=volume.per_item,
        ended=True,
        holders=(),
    )
    members = await _members(db, task.task_id, volume.annotators)
    slots = _Slots(volume, row.run_id, task.items, members)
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
        update(TaskRun).where(TaskRun.id == row.run_id).values(item_count=volume.items)
    )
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
                "assignee_membership_id": member,
                "created_at": WHEN,
                "updated_at": WHEN,
            }
            for slot, item, number, member, _ in slots
        ),
    )
    await write_rows(
        db,
        AnnotationRecord,
        (
            {
                "id": uuid.uuid5(slot, "record"),
                "task_id": task.task_id,
                "run_id": row.run_id,
                "assignment_id": slot,
                "author_membership_id": member,
                "answer_payload": answer,
                "version": 1,
                "status": "submitted",
                "saved_at": WHEN,
                "submitted_at": WHEN,
            }
            for slot, _, _, member, answer in slots
        ),
    )
    await db.commit()
    return WrittenRound(task.task_id, row.round_id, row.run_id, config_version_id)


async def _load(volume: IaaVolume) -> WrittenRound:
    engine = create_engine(DatabaseSettings())
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            return await add_iaa_volume(db, volume)
    finally:
        await engine.dispose()


def _asked() -> IaaVolume:
    parser = argparse.ArgumentParser(description="Write a finished trial round of any size.")
    parser.add_argument("output_type", choices=OUTPUT_TYPE_CATALOG.keys())
    parser.add_argument("--items", type=int, required=True)
    for name in ("per_item", "annotators", "marks", "characters", "labels"):
        default = getattr(IaaVolume, name)
        parser.add_argument(f"--{name.replace('_', '-')}", type=int, default=default)
    return IaaVolume(**vars(parser.parse_args()))


if __name__ == "__main__":
    written = asyncio.run(_load(_asked()))
    print(json.dumps({name: str(value) for name, value in asdict(written).items()}))
