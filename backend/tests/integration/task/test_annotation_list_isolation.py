"""What nobody can learn from the annotation list (Hard Rule 6).

Spec annotation-list-access "標記員的回應裡完全沒有的內容".

Two worlds of ``tests/support/annotation_world.py`` differ in nothing but a test set: whatever the
list says about that must show as a difference between their answers, byte by byte and in the
order they came. The other test marks everything that is not for an annotator and looks for the
marks.
"""

import io
import json
import logging
import uuid
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from app.modules.account.models import User
from app.modules.task.models import (
    TaskMembership,
)
from app.modules.task.repository import AnnotationTaskRepository, AnnotatorShareRepository
from app.modules.task.service import AnnotatorWorkReader, ShareKey
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.annotation_list import (
    ITEMS,
    TASK,
    TASKS,
    acting_path,
    member_of,
)
from tests.support.annotation_work import WHEN, WorkRun, add_record
from tests.support.annotation_world import (
    PEOPLE,
    RECORDS,
    STAGES,
    STATUSES,
    annotation_world,
    by_split,
    world_records,
)
from tests.support.browser import Browser
from tests.support.leak_scan import found_in, marked_file, said, secrets_of
from tests.support.publications import add_ready_task
from tests.support.task_list import Role, set_task_cell, sign_in, user_id_of
from tests.support.trial_rounds import SEED, add_trial_round

pytestmark = pytest.mark.integration


async def test_nobody_can_tell_the_test_set(app: FastAPI, migrated_engine: AsyncEngine) -> None:
    """[04-01-S195] Scenario: 哪一個角色都看不出測試集."""
    async with annotation_world(app, migrated_engine, world_records(with_test_set=False)) as plain:
        usual = {person: await plain.told(person) for person in PEOPLE}
        usual_rows = await plain.rows()
        assert await plain.test_items() == set()
    async with annotation_world(app, migrated_engine, world_records(with_test_set=True)) as marked:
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
        given_away = by_split(rows, test_items, first=first)
        assert given_away != usual_rows
        assert [row["datasetItemId"] for row in given_away] != drawn


async def test_leading_the_task_as_well_shows_no_more(
    app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 兼任專案負責人的標記員讀到的相同."""
    async with annotation_world(app, migrated_engine, world_records(with_test_set=True)) as world:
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
