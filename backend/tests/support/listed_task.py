"""An annotator who reads the list of a task that was imported and published for real (#1338).

``add_listed_task`` imports the records, publishes a round of exactly these, in an order a test
can choose in part, and signs in one of its annotators. Everybody holds every item of the round.
``Listed`` reads the list as a browser does and gives the rows back in the order of the records.
The data is made up and holds no ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskMembership
from app.modules.task.run_selection import draw
from tests.factories.datasets import SourceFile, source_file
from tests.support.annotation_list import ITEMS, acting_path, member_of, ok_data, set_config
from tests.support.browser import Browser
from tests.support.fixed_items import publish_with_seed
from tests.support.publications import ReadyTask, add_ready_task
from tests.support.task_list import Role, sign_in

__all__ = ["CALLER", "Listed", "add_listed_task", "file_of", "seed_for"]

CALLER = "caller@example.com"
SPARE = 3
"""How many records are never drawn; the official run needs some."""


@dataclass(frozen=True)
class Listed:
    """A task in its first round, and the annotator who reads the list.

    Attributes:
        task: The task; the spare records are its last items.
        browser: The annotator's browser.
        member: The annotator's membership.
    """

    task: ReadyTask
    browser: Browser
    member: uuid.UUID

    async def ask(
        self, *, role: str = "annotator", locale: str = "zh-TW", **params: Any
    ) -> httpx.Response:
        """Read a page of the dry run, or of what ``params`` say."""
        return await self.browser.request(
            "GET",
            acting_path(self.task.id, role, ITEMS),
            params={"runType": "dry_run", "limit": 100, **params},
            headers={"Accept-Language": locale},
        )

    async def page(self, **params: Any) -> dict[str, Any]:
        """Return the page as it came; it must be a ``200``."""
        return ok_data(await self.ask(**params))

    async def rows(self, **params: Any) -> list[dict[str, Any]]:
        """Return the rows of a page in the order of the records."""
        places = {str(item): place for place, item in enumerate(self.task.items)}
        found: list[dict[str, Any]] = (await self.page(**params))["items"]
        return sorted(found, key=lambda row: places[row["datasetItemId"]])

    async def found(self, typed: str, zone: str = "Asia/Taipei", **params: Any) -> list[int]:
        """Return which records, from 0, a search finds; the total must be their number."""
        places = {str(item): place for place, item in enumerate(self.task.items)}
        page = await self.page(search=typed, timeZone=zone, **params)
        assert page["total"] == len(page["items"])
        return sorted(places[row["datasetItemId"]] for row in page["items"])


def file_of(records: Sequence[Mapping[str, Any]] | bytes, public: Sequence[str]) -> SourceFile:
    """Return a source file of records with these public columns and no protected one."""
    content = records if isinstance(records, bytes) else list(records)
    return source_file(content, public=list(public))


def seed_for(
    items: Sequence[uuid.UUID], drawn: int, wanted: Callable[[Sequence[int]], bool]
) -> str:
    """Return the first seed whose draw of ``drawn`` items is a wanted one.

    Args:
        items: Every item of the dataset, in source order.
        drawn: How many the round takes.
        wanted: Whether a round will do, given its list as the places of the records, from 0.
    """
    places = {item: place for place, item in enumerate(items)}
    seeds = (f"seed-{number}" for number in range(1_000_000))
    return next(
        seed
        for seed in seeds
        if wanted([places[item] for item in draw(items, frozenset(), seed, drawn)])
    )


async def add_listed_task(
    client: httpx.AsyncClient,
    db: AsyncSession,
    records: Sequence[Mapping[str, Any]] | bytes,
    roles: Mapping[str, str],
    *,
    public: Sequence[str] | None = None,
    files: Sequence[SourceFile] = (),
    thread: Mapping[str, str | None] | None = None,
    drawn: int | None = None,
    wanted: Callable[[Sequence[int]], bool] | None = None,
    email: str = CALLER,
    **config: Any,
) -> Listed:
    """Import, publish and sign in; see the module.

    Args:
        client: The test client.
        db: The test session; committed.
        records: The records of the round, or the file's bytes when their spelling matters. Not
            more than twelve, as the seed is looked for, unless ``wanted`` is given.
        roles: The columns with a role, in the declared order.
        public: The public columns; those with a role when omitted.
        files: Source files in place of ``records``; the last one holds the spare records.
        thread: The settings of the dialogue.
        drawn: How many items the round takes; the records when omitted.
        wanted: As in ``seed_for``; exactly the records, in any order, when omitted.
        email: The annotator's.
        config: More keys of the stored settings.
    """
    raw = json.loads(records) if isinstance(records, bytes) else list(records)
    names = list(public if public is not None else roles)
    # Every declared column has to be in a file, so a spare record has all there are.
    whole = {name: value for record in reversed(raw) for name, value in record.items()}
    spare = file_of([whole] * SPARE, names)
    drawn = drawn or len(raw)
    task = await add_ready_task(
        client,
        db,
        files=files or [file_of(records, names), spare],
        sampling_value=drawn,
        annotators=2,
    )
    browser = await sign_in(client, db, email, Role(task.id, "annotator"))
    await set_config(
        db,
        task.id,
        field_role_map=dict(roles),
        field_order=list(roles),
        thread_field_map=None if thread is None else dict(thread),
        **config,
    )
    leader = await db.scalar(
        select(TaskMembership.user_id).where(
            TaskMembership.task_id == task.id, TaskMembership.task_role == "project_leader"
        )
    )
    assert leader is not None
    chosen = wanted or (lambda places: set(places) == set(range(len(raw))))
    await publish_with_seed(db, task.id, leader, seed_for(task.items, drawn, chosen))
    return Listed(task, browser, await member_of(db, task.id, email))
