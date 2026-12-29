"""One published task that two tests can make alike but for what is protected (#773, #1279).

``World`` is a task whose dataset went through the real import. Two of them have the same public
records, the same item identifiers and the same seed, so their answers may only differ in what
the protected half says. ``world_records`` gives the pair with and without a test set.
"""

import re
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

import httpx
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.permissions import TaskRole
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.task.models import TaskAnnotationAssignment, TaskRun, TaskRunItem
from tests.factories.datasets import SourceFile, source_file
from tests.integration.conftest import reset_audit_schema
from tests.support.annotation_list import (
    DRAFT,
    ITEMS,
    SENT,
    TASK,
    TASKS,
    UNTOUCHED,
    acting_path,
    ok_data,
    read_as,
    set_config,
)
from tests.support.annotation_work import WHEN, WorkRun, add_record
from tests.support.browser import Browser
from tests.support.fixed_items import bind_fixed_dataset, publish_with_seed
from tests.support.frozen_settings import default_fragments
from tests.support.publications import add_ready_task
from tests.support.registration import masked, serve
from tests.support.task_list import Role, sign_in, user_id_of

__all__ = [
    "PEOPLE",
    "RECORDS",
    "REVIEW_UNITS",
    "SEARCHES",
    "SPARE",
    "STAGES",
    "STATUSES",
    "World",
    "annotation_world",
    "by_split",
    "world_records",
]

RECORDS = 12
"""How many items the round draws; the dataset has a few more, for the official run."""
SPARE = 3
STAGES = ("dry_run", "official_run")
STATUSES = (None, "submitted", "saved", "pending")
REVIEW_UNITS = "review-units"
_RUN = re.compile(rb'"runId":"[0-9a-f-]{36}"')
"""Which run a list is of is random."""
LISTS: Mapping[str, tuple[str, tuple[dict[str, str], ...]]] = {
    "annotator": (ITEMS, ({}, *({"status": each} for each in STATUSES if each))),
    "reviewer": (
        REVIEW_UNITS,
        ({}, *({"state": each} for each in ("pending", "disputed", "finalized"))),
    ),
}
"""The list each role has, and everything it can be filtered by."""
STATES = (SENT, UNTOUCHED, DRAFT, UNTOUCHED, SENT)
SEARCHES = (
    *("公開的文字", "公開的文字 7", "ASP-00", "已送出", "2026-12"),
    *("CANARY-ANSWER", "gold", "split", "test", "train", "nothing has this"),
)
"""What everybody looks for: what is there, the answers and the names around them, and nothing."""
PEOPLE: Mapping[str, tuple[TaskRole, ...]] = {
    "annotator": ("annotator",),
    "reviewer": ("reviewer",),
    "leader who annotates": ("project_leader", "annotator"),
}


def world_records(*, with_test_set: bool) -> SourceFile:
    """Return the same public records, with every third one in the test set or none at all."""
    records: list[dict[str, Any]] = [
        {"id": f"ASP-{row:03}", "text": f"公開的文字 {row}"}
        for row in range(1, RECORDS + SPARE + 1)
    ]
    if not with_test_set:
        return source_file(records, public=["id", "text"])
    for number, record in enumerate(records):
        record["split"] = "test" if number % 3 == 0 else "train"
        record["gold"] = "CANARY-ANSWER"
    return source_file(records, public=["id", "text"], split=["split"], answer=["gold"])


@dataclass(frozen=True)
class World:
    """One published task with the three kinds of people, while the app serves it."""

    http: httpx.AsyncClient
    db: AsyncSession
    task_id: uuid.UUID
    people: Mapping[str, Browser]

    async def told(self, person: str) -> dict[str, bytes]:
        """Return the body of every read the person can do, by what was asked."""
        role = "reviewer" if person == "reviewer" else "annotator"
        part, filters = LISTS[role]
        browser, bodies = self.people[person], {}
        asked: list[tuple[str, dict[str, Any]]] = [(TASKS, {})]
        for stage in STAGES:
            asked.append((acting_path(self.task_id, role, TASK), {"runType": stage}))
            for chosen in filters:
                for offset in range(0, RECORDS + 5, 5):
                    page = {"runType": stage, **chosen, "limit": 5, "offset": offset}
                    asked.append((acting_path(self.task_id, role, part), page))
        for chosen in filters:
            for typed in SEARCHES:
                page = {**chosen, "search": typed, "timeZone": "Asia/Taipei", "limit": 5}
                asked.append((acting_path(self.task_id, role, part), {"runType": "dry_run"} | page))
        for path, params in asked:
            headers = {"Accept-Language": "zh-TW"}
            response = await browser.request("GET", path, params=params, headers=headers)
            ok_data(response)
            name = f"{path.rsplit('/', 1)[-1]} {params}"
            bodies[name] = _RUN.sub(b'"runId":"-"', masked(response, str(self.task_id)))
        return bodies

    async def rows(self, person: str = "annotator") -> list[dict[str, Any]]:
        """Return the person's whole list, page by page, as it came."""
        found: list[dict[str, Any]] = []
        while True:
            page = ok_data(
                await read_as(
                    self.people[person],
                    self.task_id,
                    "annotator",
                    ITEMS,
                    runType="dry_run",
                    limit=5,
                    offset=len(found),
                )
            )
            found += page["items"]
            if page["nextOffset"] is None:
                return found

    async def drawn(self) -> list[str]:
        """Return the items of the run by their stored position."""
        await self.db.rollback()
        items = await self.db.scalars(
            select(TaskRunItem.dataset_item_id).order_by(TaskRunItem.list_position)
        )
        return [str(item) for item in items]

    async def test_items(self) -> set[str]:
        """Return the items that belong to the test set; nobody else asks this."""
        items = await self.db.scalars(
            select(DatasetItemPrivate.dataset_item_id).where(
                DatasetItemPrivate.declared_split == "test"
            )
        )
        return {str(item) for item in items}


@asynccontextmanager
async def annotation_world(
    app: FastAPI,
    engine: AsyncEngine,
    file: SourceFile,
    *,
    config: Mapping[str, Any] | None = None,
    worked: bool = True,
    facts: Mapping[str, object] | None = None,
    prepare: Callable[[AsyncSession, uuid.UUID], Awaitable[None]] | None = None,
) -> AsyncIterator[World]:
    """Make a world in an empty database, serve it, and empty the database again.

    Args:
        app: The application.
        engine: The migrated test engine.
        file: The dataset: ``RECORDS`` items are drawn from it.
        config: Keys of the settings to change before they are published.
        worked: Whether the annotators have done something with their items.
        facts: Column facts in the place of the ones the import counted.
        prepare: What else to do with the task before it is published.
    """
    await reset_audit_schema(engine)
    try:
        async with serve(app) as http, async_sessionmaker(engine, expire_on_commit=False)() as db:
            task = await add_ready_task(
                http,
                db,
                rows=None,
                sampling_value=RECORDS,
                min_annotators=2,
                annotators=0,
            )
            await bind_fixed_dataset(db, task.id, [file], facts=facts)
            people = {
                name: await sign_in(
                    http,
                    db,
                    f"{name.replace(' ', '-')}@example.com",
                    *(Role(task.id, role) for role in roles),
                )
                for name, roles in PEOPLE.items()
            }
            leader = await user_id_of(db, "leader-who-annotates@example.com")
            settings = {"output_configs": default_fragments("single_label"), **(config or {})}
            await set_config(db, task.id, **settings)
            if prepare is not None:
                await prepare(db, task.id)
            await publish_with_seed(db, task.id, leader, "a-fixed-seed")
            if worked:
                await _annotate(db, task.id)
            yield World(http, db, task.id, people)
    finally:
        await reset_audit_schema(engine)


async def _annotate(db: AsyncSession, task_id: uuid.UUID) -> None:
    """Let both annotators work the same way on the same places of the list, long ago."""
    run = await db.scalar(select(TaskRun).where(TaskRun.task_id == task_id))
    assert run is not None
    work = WorkRun(task_id, run.task_run_cycle_id, run.id)
    slots = await db.execute(
        select(
            TaskAnnotationAssignment.id,
            TaskAnnotationAssignment.assignee_membership_id,
            TaskRunItem.list_position,
        )
        .join(
            TaskRunItem,
            TaskRunItem.dataset_item_id == TaskAnnotationAssignment.dataset_item_id,
        )
        .order_by(TaskRunItem.list_position)
    )
    for slot, member, position in slots.all():
        state = STATES[position % len(STATES)]
        if state is not None:
            assert member is not None
            when = WHEN + timedelta(minutes=position)
            await add_record(db, work, slot, member, state, answer="positive", at=when)


def by_split(
    rows: Sequence[dict[str, Any]], test_items: set[str], *, first: bool
) -> list[dict[str, Any]]:
    """Return the rows as a list ordered by the split would have them."""
    return sorted(rows, key=lambda row: (row["datasetItemId"] in test_items) != first)
