"""What nobody can learn from the annotation list (Hard Rule 6).

Spec annotation-list-access "標記員的回應裡完全沒有的內容".

``World`` is one task whose dataset went through the real import. Two of them have the same
public records, the same item identifiers and the same seed, and only one has a test set: whatever
the list says about that must show as a difference between their answers, byte by byte and in the
order they came. The other test marks everything that is not for an annotator and looks for the
marks.
"""

import io
import json
import logging
import uuid
from collections.abc import AsyncIterator, Callable, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.permissions import TaskRole
from app.modules.account.models import User
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.task.models import (
    TaskAnnotationAssignment,
    TaskMembership,
    TaskRun,
    TaskRunItem,
)
from app.modules.task.repository import AnnotationTaskRepository, AnnotatorShareRepository
from app.modules.task.service import AnnotatorWorkReader, ShareKey
from tests.factories.accounts import add_user
from tests.factories.datasets import SourceFile, source_file
from tests.factories.tasks import add_membership
from tests.integration.conftest import reset_audit_schema
from tests.support.annotation_list import (
    DRAFT,
    ITEMS,
    SENT,
    TASK,
    TASKS,
    UNTOUCHED,
    acting_path,
    member_of,
    ok_data,
    read_as,
)
from tests.support.annotation_work import WHEN, WorkRun, add_record
from tests.support.browser import Browser
from tests.support.fixed_items import bind_fixed_dataset, publish_with_seed
from tests.support.leak_scan import found_in, marked_file, said, secrets_of
from tests.support.publications import add_ready_task
from tests.support.registration import masked, serve
from tests.support.task_list import Role, set_task_cell, sign_in, user_id_of
from tests.support.trial_rounds import SEED, add_trial_round

pytestmark = pytest.mark.integration

RECORDS = 12
"""How many items the round draws; the dataset has a few more, for the official run."""
SPARE = 3
STAGES = ("dry_run", "official_run")
STATUSES = (None, "submitted", "saved", "pending")
STATES = (SENT, UNTOUCHED, DRAFT, UNTOUCHED, SENT)
PEOPLE: Mapping[str, tuple[TaskRole, ...]] = {
    "annotator": ("annotator",),
    "reviewer": ("reviewer",),
    "leader who annotates": ("project_leader", "annotator"),
}


def _records(*, with_test_set: bool) -> SourceFile:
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
        browser, bodies = self.people[person], {}
        asked: list[tuple[str, dict[str, Any]]] = [(TASKS, {})]
        for stage in STAGES:
            asked.append((acting_path(self.task_id, role, TASK), {"runType": stage}))
            for status in STATUSES:
                query = {"runType": stage} | ({} if status is None else {"status": status})
                for offset in range(0, RECORDS + 5, 5):
                    page = {**query, "limit": 5, "offset": offset}
                    asked.append((acting_path(self.task_id, role, ITEMS), page))
        for path, params in asked:
            response = await browser.request("GET", path, params=params)
            ok_data(response)
            name = f"{path.rsplit('/', 1)[-1]} {params}"
            bodies[name] = masked(response, str(self.task_id))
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
async def _world(app: FastAPI, engine: AsyncEngine, file: SourceFile) -> AsyncIterator[World]:
    """Make a world in an empty database, serve it, and empty the database again."""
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
            await bind_fixed_dataset(db, task.id, [file])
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
            await publish_with_seed(db, task.id, leader, "a-fixed-seed")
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
            when = WHEN + timedelta(minutes=position)
            await add_record(db, work, slot, member, state, at=when)


def _by_split(
    rows: Sequence[dict[str, Any]], test_items: set[str], *, first: bool
) -> list[dict[str, Any]]:
    """Return the rows as a list ordered by the split would have them."""
    return sorted(rows, key=lambda row: (row["datasetItemId"] in test_items) != first)


async def test_nobody_can_tell_the_test_set(app: FastAPI, migrated_engine: AsyncEngine) -> None:
    """[04-01-S195] Scenario: 哪一個角色都看不出測試集."""
    async with _world(app, migrated_engine, _records(with_test_set=False)) as plain:
        usual = {person: await plain.told(person) for person in PEOPLE}
        usual_rows = await plain.rows()
        assert await plain.test_items() == set()
    async with _world(app, migrated_engine, _records(with_test_set=True)) as marked:
        told = {person: await marked.told(person) for person in PEOPLE}
        rows = await marked.rows()
        drawn, test_items = await marked.drawn(), await marked.test_items()

    assert told == usual
    order = [row["datasetItemId"] for row in rows]
    assert order == drawn
    assert len(order) == RECORDS
    assert 0 < len(test_items & set(order)) < RECORDS
    empty = json.loads(told["reviewer"][next(iter(k for k in told["reviewer"] if ITEMS in k))])
    assert (empty["data"]["items"], empty["data"]["total"]) == ([], 0)
    assert told["leader who annotates"] == told["annotator"]
    # The comparison is worth something: an order by the split would fail both checks.
    for first in (True, False):
        given_away = _by_split(rows, test_items, first=first)
        assert given_away != usual_rows
        assert [row["datasetItemId"] for row in given_away] != drawn


async def test_leading_the_task_as_well_shows_no_more(
    app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 兼任專案負責人的標記員讀到的相同."""
    async with _world(app, migrated_engine, _records(with_test_set=True)) as world:
        both = await world.told("leader who annotates")
        await world.db.execute(
            update(TaskMembership)
            .where(
                TaskMembership.task_id == world.task_id,
                TaskMembership.task_role == "project_leader",
            )
            .values(membership_status="removed")
        )
        await world.db.commit()

        assert await world.told("leader who annotates") == both


# --- 每一種不提供的內容都帶記號 ---------------------------------------------------------

STAGE_ITEMS = 734_173_417
"""How many items the stage says it has; long enough never to be part of an identifier."""
OTHER_NAME = "CANARY-OTHER-NAME"
WORK = "CANARY-WORK"


async def test_nothing_marked_is_told_or_logged(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenarios: 每一種不提供的內容都帶記號; 沒有標記員人數的欄位: three annotators in turn."""
    db = account_db
    task = await add_ready_task(
        client, db, status="dry_run_in_progress", files=[marked_file(6)], annotators=0
    )
    caller = await sign_in(client, db, "caller@example.com", Role(task.id, "annotator"))
    me = await member_of(db, task.id, "caller@example.com")
    others = []
    for number in (1, 2):
        user = await add_user(db, email=f"CANARY-{number}@example.com", plain=None)
        await db.execute(update(User).where(User.id == user.id).values(name=OTHER_NAME))
        others.append(await add_membership(db, task_id=task.id, user_id=user.id))
    run = await add_trial_round(
        db,
        task.id,
        item_count=STAGE_ITEMS,
        holders=[me, others[0].id, others[1].id, me, others[0].id, others[1].id],
    )
    work = WorkRun(task.id, run.cycle_id, run.run_id)
    for slot, member in zip(run.slots[:3], [me, *(each.id for each in others)], strict=True):
        await add_record(db, work, slot, member, "submitted", answer=WORK)
    outsider = await sign_in(client, db, "outsider@example.com")
    secrets = await secrets_of(db) | {
        "work": WORK,
        "other name": OTHER_NAME,
        "other mail": "CANARY-1@example.com",
        "seed": SEED,
        "stage": str(STAGE_ITEMS),
        **{f"other member {n}": str(each.id) for n, each in enumerate(others)},
        **{f"other account {n}": str(each.user_id) for n, each in enumerate(others)},
        **{f"assignment {n}": str(slot) for n, slot in enumerate(run.slots)},
        "run": str(run.run_id),
        "cycle": str(run.cycle_id),
    }
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)

    responses = [await _ask(caller, task.id, **asked) for asked in _questions()]
    responses.append(await outsider.request("GET", acting_path(task.id, "annotator", ITEMS)))
    responses.append(await Browser(client).request("GET", acting_path(task.id, "annotator", TASK)))
    await set_task_cell(matrix_db, "annotator", "annotation.annotate", False)
    responses += [
        await _ask(caller, task.id, part=part, runType="dry_run") for part in (TASK, ITEMS)
    ]

    assert {each.status_code for each in responses} == {200, 401, 403, 404, 422}
    told = "\n".join(said(each) for each in responses)
    assert found_in(told, secrets) == []
    logged = log.getvalue() + "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
    marked = {name: secret for name, secret in secrets.items() if "CANARY" in secret}
    assert found_in(logged, marked, hints=False) == []
    assert found_in(await _reprs(db, task.id, me, run.run_id), marked) == []


def _questions() -> list[dict[str, Any]]:
    """Return every kind of read of the three endpoints, and requests of a wrong shape."""
    asked: list[dict[str, Any]] = [{"part": None}, {"part": None, "offset": 5}]
    for stage in STAGES:
        asked.append({"part": TASK, "runType": stage})
        for status in STATUSES:
            more = {} if status is None else {"status": status}
            asked += [
                {"part": ITEMS, "runType": stage, "limit": 1, "offset": offset, **more}
                for offset in (0, 1, 9)
            ]
    wrong = ({"status": "test"}, {"split": "test", "runType": "x"}, {"limit": 0}, {})
    return [
        *({**each, "locale": locale} for locale in ("en", "zh-TW") for each in asked),
        *({"part": ITEMS, **each} for each in wrong),
    ]


async def _ask(
    browser: Browser, task_id: uuid.UUID, *, part: str | None, locale: str = "en", **params: Any
) -> httpx.Response:
    path = TASKS if part is None else acting_path(task_id, "annotator", part)
    return await browser.request("GET", path, params=params, headers={"Accept-Language": locale})


async def _reprs(db: AsyncSession, task_id: uuid.UUID, member: uuid.UUID, run_id: uuid.UUID) -> str:
    """Return how the objects behind the answers print themselves, as a traceback would."""
    share = ShareKey(member, run_id)
    user_id = await user_id_of(db, "caller@example.com")
    return repr(
        [
            await AnnotationTaskRepository(db).find(task_id, user_id, "annotator"),
            await AnnotatorShareRepository(db).page(share, None, 100, 0),
            await AnnotatorWorkReader(db).read([share], now=WHEN),
        ]
    )
