"""How long one submission takes when only the last of very many items is left (#1317, D6).

``scripts/measure-annotation-reads.mjs`` sends this file to ``python -`` in the measured back-end
container, so it imports the application and nothing of the tests. It submits a changed answer to
an item of the only run there is, as the annotator who holds it, through the service that the route
calls: the first of the list, or the one at the place that is given, ``python - 2``. It prints four
times in seconds: finding the next item from the call to its answer, which includes building and
compiling the statements, as every run is a new process; what the database took of that; the whole
submission; and how long its locks were held.
"""

import asyncio
import json
import sys
import time
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import timedelta
from typing import Any

from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.authz import AccessGrant
from app.core.clock import utc_now
from app.core.config import DatabaseSettings
from app.core.db import create_engine
from app.core.permissions import PermissionKey
from app.modules.account.models import AccountSession
from app.modules.task.answer_revision import encode
from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskMembership,
    TaskRunItem,
)
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository.next_item import NextItemRepository
from app.modules.task.schemas import AnnotationWriteRequest
from app.modules.task.service import AnnotationWriteService
from app.modules.task.workspace_settings import WorkspaceCatalog

FIRST_WRITE = "UPDATE task_membership"
NEXT = "list_position"
"""What only the statements that look for the next item hold, after the first write."""


class Stopwatch:
    """Times the statements of one submission from the engine's own events."""

    def __init__(self, engine: AsyncEngine) -> None:
        self.locked_at = 0.0
        self.released_at = 0.0
        self.finding = 0.0
        self.statements = 0
        self._started = 0.0
        sync = engine.sync_engine
        event.listen(sync, "before_cursor_execute", self._before)
        event.listen(sync, "after_cursor_execute", self._after)
        event.listen(sync, "commit", self._commit)

    def _before(self, _conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        self._started = time.perf_counter()
        self.statements += 1
        if statement.startswith(FIRST_WRITE):
            self.locked_at = self._started

    def _after(self, _conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if self.locked_at and NEXT in statement:
            self.finding += time.perf_counter() - self._started

    def _commit(self, _conn: Any) -> None:
        self.released_at = time.perf_counter()


@contextmanager
def _timed_search() -> Iterator[list[float]]:
    """Time every search for the next item from its call to its answer."""
    search, took = NextItemRepository.next_unsubmitted, list[float]()

    async def timed(self: NextItemRepository, *given: Any) -> uuid.UUID | None:
        started = time.perf_counter()
        try:
            return await search(self, *given)
        finally:
            took.append(time.perf_counter() - started)

    NextItemRepository.next_unsubmitted = timed  # type: ignore[method-assign, assignment]
    try:
        yield took
    finally:
        NextItemRepository.next_unsubmitted = search  # type: ignore[method-assign]


async def _first(db: AsyncSession, task_id: uuid.UUID | None, place: int) -> Any:
    """Return the item at a place of the list with its slot, its holder and its record."""
    of_task = [] if task_id is None else [TaskAnnotationAssignment.task_id == task_id]
    slot = TaskAnnotationAssignment
    return (
        await db.execute(
            select(
                slot.id,
                slot.task_id,
                slot.dataset_item_id,
                TaskMembership.user_id,
                AnnotationRecord.id.label("record_id"),
                AnnotationRecord.version,
            )
            .join(TaskRunItem, TaskRunItem.dataset_item_id == slot.dataset_item_id)
            .join(TaskMembership, TaskMembership.id == slot.assignee_membership_id)
            .join(AnnotationRecord, AnnotationRecord.assignment_id == slot.id)
            .where(TaskRunItem.list_position == place, *of_task)
        )
    ).one()


async def _session_of(db: AsyncSession, user_id: uuid.UUID) -> uuid.UUID | None:
    return await db.scalar(
        select(AccountSession.id).where(AccountSession.user_id == user_id).limit(1)
    )


async def submit_once(
    engine: AsyncEngine, task_id: uuid.UUID | None = None, place: int = 1
) -> tuple[dict[str, float], int]:
    """Submit a changed answer to one item once.

    Args:
        engine: An engine on the database; its statements are watched from now on.
        task_id: The task; may be left out when there is only one.
        place: The place of the item in the list, from 1; it was submitted before.

    Returns:
        The four times in seconds, and how many statements were sent.
    """
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as db:
        first = await _first(db, task_id, place)
        session_id = await _session_of(db, first.user_id)
    label = ("positive", "neutral", "negative")[first.version % 3]
    body = AnnotationWriteRequest.model_validate(
        {
            "revision": encode(first.id, first.record_id, first.version),
            "startedAt": utc_now() - timedelta(minutes=1),
            "leadTimeMs": 1_000,
            "outputs": [
                {
                    "outputType": "single_label",
                    "value": {"paths": [[label]]},
                    "bypassed": False,
                    "bypassReason": "",
                }
            ],
        }
    )
    grant = AccessGrant(
        principal=Principal(
            user_id=first.user_id, session_id=session_id or uuid.uuid4(), role="user"
        ),
        key=PermissionKey.ANNOTATION_ANNOTATE,
        task_id=first.task_id,
        task_roles=frozenset({"annotator"}),
        effective_roles=frozenset({"annotator"}),
        acting_role="annotator",
        matrix_version=1,
    )
    watch = Stopwatch(engine)
    async with sessions() as db:
        catalog = WorkspaceCatalog(OUTPUT_TYPE_CATALOG, OUTPUT_SETTINGS_CATALOG)
        service = AnnotationWriteService(db, catalog=catalog)
        started = time.perf_counter()
        with _timed_search() as searches:
            outcome = await service.write(
                grant, "dry_run", str(first.dataset_item_id), body, "submission"
            )
        took = time.perf_counter() - started
    assert outcome.next_item_id is not None
    return {
        "next item": sum(searches),
        "next item, database": watch.finding,
        "submission": took,
        "locks held": watch.released_at - watch.locked_at,
    }, watch.statements


async def main() -> dict[str, float]:
    """Submit once to the only run of the configured database and return the times."""
    engine = create_engine(DatabaseSettings())
    try:
        times, _ = await submit_once(engine, place=int(sys.argv[1]) if sys.argv[1:] else 1)
        return times
    finally:
        await engine.dispose()


if __name__ == "__main__":
    print(json.dumps(asyncio.run(main())))
