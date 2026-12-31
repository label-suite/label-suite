"""Saving and submitting answers through the real routes (annotation-submission).

``write_body`` is a request that is refused for nothing but what a test changes in it. The
answers are made up and hold no ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from collections.abc import Iterable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Annotated, Any, Literal

import httpx
from fastapi import Depends, FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import Clock, utc_now
from app.core.db import Base, get_db
from app.modules.task.answer_revision import encode
from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    AnnotationReviewUnit,
    Task,
    TaskAnnotationAssignment,
    TaskMembership,
)
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.service import AnnotationWriteService, get_annotation_write_service
from app.modules.task.service.annotation_events import AllSubmitted, after_all_submitted
from app.modules.task.workspace_settings import WorkspaceCatalog
from tests.factories.datasets import source_file
from tests.support.annotation_list import ok_data, set_config
from tests.support.annotation_workspace import QUEUE, Workspace, add_workspace, part_path
from tests.support.browser import Browser
from tests.support.trial_rounds import RoundRow, add_trial_round

__all__ = [
    "ACTIONS",
    "NOBODYS",
    "STARTED",
    "Action",
    "Desk",
    "add_desk",
    "add_second_slot",
    "is_next_search",
    "label",
    "output",
    "put",
    "send_write",
    "served_at",
    "stored",
    "write_body",
    "write_path",
]

type Action = Literal["draft", "submission"]
ACTIONS: tuple[Action, ...] = ("draft", "submission")

STARTED = "2026-12-23T01:00:00.000Z"
"""When every item was opened, unless a test says otherwise."""

NOBODYS = encode(uuid.UUID(int=1317), None, 0)
"""A revision of the right form for a slot that does not exist."""


def write_path(
    task_id: uuid.UUID | str, item: object, action: Action, role: str = "annotator"
) -> str:
    """Return the path of a write of an item's answer."""
    return part_path(task_id, f"{QUEUE}/{item}/annotation-{action}", role)


def output(
    kind: str, value: object = None, *, bypassed: bool = False, reason: str = ""
) -> dict[str, Any]:
    """Return the answer to one output type; without a value it is not begun."""
    return {"outputType": kind, "value": value, "bypassed": bypassed, "bypassReason": reason}


def write_body(
    outputs: Sequence[dict[str, Any]] = (), revision: str = NOBODYS, **changes: Any
) -> dict[str, Any]:
    """Return the body of a write."""
    return {
        "revision": revision,
        "startedAt": STARTED,
        "leadTimeMs": 42_000,
        "outputs": list(outputs),
    } | changes


async def put(browser: Browser, path: str, content: Any, *, csrf: bool = True) -> httpx.Response:
    """Send raw ``content`` as the JSON body of a write for the dry run."""
    return await browser.request(
        "PUT",
        path,
        csrf=csrf,
        params={"runType": "dry_run"},
        content=content,
        headers={"Content-Type": "application/json", "Accept-Language": "en"},
    )


async def send_write(
    browser: Browser, task_id: uuid.UUID, item: object, action: Action, body: dict[str, Any]
) -> httpx.Response:
    """Send one write for the dry run."""
    return await put(browser, write_path(task_id, item, action), json.dumps(body))


def label(name: str = "positive") -> dict[str, Any]:
    """Return a complete answer to ``single_label`` with its shipped options."""
    return output("single_label", {"paths": [[name]]})


def is_next_search(statement: str) -> bool:
    """Whether a statement looks for the next item, which the one for waiting reviews does not."""
    ordered = "ORDER BY task_run_item.task_run_id, task_run_item.list_position" in " ".join(
        statement.split()
    )
    return ordered and "annotation_review_unit" not in statement


@dataclass(frozen=True)
class Desk:
    """An annotator with items of a dry run in progress, who writes through the real routes."""

    mine: Workspace
    round: RoundRow
    db: AsyncSession

    @property
    def items(self) -> tuple[uuid.UUID, ...]:
        """The items, in list order."""
        return self.mine.task.items

    async def revision(self, number: int = 0) -> str:
        """Return the revision of the item's live answer as committed now."""
        await self.db.rollback()
        slot = self.round.slots[number]
        record = (
            await self.db.execute(
                select(AnnotationRecord.id, AnnotationRecord.version).where(
                    AnnotationRecord.assignment_id == slot, AnnotationRecord.status != "abandoned"
                )
            )
        ).one_or_none()
        return encode(slot, None, 0) if record is None else encode(slot, *record)

    async def send(
        self,
        action: Action,
        *outputs: dict[str, Any],
        number: int = 0,
        revision: str | None = None,
        **changes: Any,
    ) -> httpx.Response:
        """Write an answer to the item, by default with its current revision."""
        body = write_body(outputs, revision or await self.revision(number), **changes)
        return await send_write(
            self.mine.browser, self.mine.task.id, self.items[number], action, body
        )

    async def wrote(self, action: Action, *outputs: dict[str, Any], **how: Any) -> dict[str, Any]:
        """Write an answer that has to be taken and return ``data``."""
        return ok_data(await self.send(action, *outputs, **how))

    async def records(self) -> list[AnnotationRecord]:
        """Return the stored answers, the earliest first."""
        await self.db.rollback()
        found = await self.db.scalars(
            select(AnnotationRecord)
            .order_by(AnnotationRecord.saved_at)
            .execution_options(populate_existing=True)
        )
        return self._apart(found)

    async def events(self) -> list[AnnotationHistoryEvent]:
        """Return the history, in the order it happened."""
        await self.db.rollback()
        event = AnnotationHistoryEvent
        found = await self.db.scalars(select(event).order_by(event.occurred_at, event.event_no))
        return self._apart(found)

    def _apart[Row: Base](self, found: Iterable[Row]) -> list[Row]:
        """Take the rows out of the session, so that the next read does not make them expire."""
        rows = list(found)
        for row in rows:
            self.db.expunge(row)
        return rows


async def add_desk(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *outputs: str,
    texts: Sequence[str] = ("Ann met Bob in Rome.",),
    config: dict[str, Any] | None = None,
    email: str = "caller@example.com",
) -> Desk:
    """Publish a dry run whose items are all the caller's.

    The dataset has two records more than the run, which belong to nobody.

    Args:
        client: The test client of the app.
        db: The test session; every write is committed.
        outputs: The output types, with their declared default settings; ``single_label``
            when there is none.
        texts: The input of each item.
        config: Keys of the settings to change before they are published.
        email: The caller.
    """
    records = [{"id": f"r{number}", "text": text} for number, text in enumerate([*texts, "", ""])]
    mine = await add_workspace(
        client,
        db,
        [source_file(records, public=["id", "text"])],
        email=email,
        outputs=outputs or ("single_label",),
    )
    if config:
        await set_config(db, mine.task.id, **config)
    run = await add_trial_round(db, mine.task.id, holders=[mine.member] * len(texts))
    return Desk(mine, run, db)


async def add_second_slot(db: AsyncSession, slot_id: uuid.UUID, holder: uuid.UUID) -> uuid.UUID:
    """Give the item of a slot to somebody else as well, and commit."""
    first = await db.get_one(TaskAnnotationAssignment, slot_id)
    slot = TaskAnnotationAssignment(
        id=uuid.uuid4(),
        task_id=first.task_id,
        task_run_id=first.task_run_id,
        dataset_item_id=first.dataset_item_id,
        slot_no=2,
        assignee_membership_id=holder,
    )
    db.add(slot)
    await db.commit()
    return slot.id


async def stored(db: AsyncSession) -> list[list[tuple[Any, ...]]]:
    """Return every row a write can touch, as committed now."""
    await db.rollback()
    tables = (
        AnnotationRecord,
        AnnotationHistoryEvent,
        AnnotationReviewUnit,
        TaskMembership,
        TaskAnnotationAssignment,
        Task,
    )
    return [
        sorted((tuple(row) for row in await db.execute(select(model.__table__))), key=repr)
        for model in tables
    ]


@contextmanager
def served_at(
    app: FastAPI, clock: Clock = utc_now, *, all_submitted: AllSubmitted = after_all_submitted
) -> Iterator[None]:
    """Serve the writes of answers with this clock, and this to be told of the last one."""

    def service(db: Annotated[AsyncSession, Depends(get_db)]) -> AnnotationWriteService:
        catalog = WorkspaceCatalog(OUTPUT_TYPE_CATALOG, OUTPUT_SETTINGS_CATALOG)
        return AnnotationWriteService(db, catalog=catalog, clock=clock, all_submitted=all_submitted)

    app.dependency_overrides[get_annotation_write_service] = service
    try:
        yield
    finally:
        app.dependency_overrides.pop(get_annotation_write_service, None)
