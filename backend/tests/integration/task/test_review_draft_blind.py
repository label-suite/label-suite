"""Nobody can tell that a reviewer has decided something (system-design V8).

Covers "別的審核員有沒有動作看不出來" of the spec review-workspace-access and
"還沒送出的審核判斷不留事件" of annotation-history.

A draft is saved through the real route. Everybody else reads everything he can before and after
it, and both times have to be the same text.
"""

import io
import uuid
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.core.config import Settings
from app.core.permissions import TaskRole
from app.modules.task.models import AnnotationHistoryEvent, TaskMembership
from app.modules.task.service import REVIEW_STANDINGS, HistoryReader
from tests.support.annotation_list import ITEMS, TASK, TASKS, acting_path
from tests.support.annotation_workspace import FRAME as OWN_FRAME
from tests.support.annotation_workspace import QUEUE as OWN_QUEUE
from tests.support.annotation_writes import label
from tests.support.browser import Browser
from tests.support.leak_scan import said
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import give_unit
from tests.support.review_workspace import (
    FILE,
    FRAME,
    UNIT,
    UNITS,
    Reviewer,
    as_reviewer,
    call,
    decision,
)
from tests.support.task_members import impact_path

pytestmark = pytest.mark.integration

MARK = "CANARY-draft"
JIA, YI, ARBITER = range(3)
SETTINGS = ("", "/task-member-overview", "/task-overview", "/task-settings-detail")


async def _floor(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Floor, Reviewer]:
    floor = await add_floor(client, db, reviewers=2, arbiters=1, slots=1, kind="dry_run")
    [slot] = floor.slots
    assert (await floor.write(slot, label())).status_code == 200
    await give_unit(db, slot, floor.reviewers[JIA])
    return floor, await as_reviewer(client, floor, floor.reviewers[JIA])


def _plain(response: httpx.Response) -> str:
    """Return all a response says but which request it was and when."""
    text = said(response)
    if response.headers["Content-Type"].startswith("application/json"):
        body = response.json()
        text = text.replace(body["traceId"], "-").replace(body["timestamp"], "-")
    return text


async def _everything(floor: Floor, people: dict[str, tuple[str, Browser]]) -> dict[str, str]:
    """Return everything each of ``people`` is told, refusals too, by who and what was asked."""
    task_id, told = floor.ready.id, {}
    [slot] = floor.slots
    item, writer = await floor.item_of(slot), floor.annotators[0].member
    stage = {"runType": floor.kind}
    pages: list[tuple[str, dict[str, Any]]] = [
        *((f"/api/v1/tasks/{task_id}{part}", {}) for part in SETTINGS),
        *((impact_path(task_id, member), {}) for member in floor.reviewers),
        (TASKS, {}),
    ]
    for name, (role, browser) in people.items():
        own = [
            (acting_path(task_id, role, part), stage)
            for part in (TASK, ITEMS, OWN_FRAME, OWN_QUEUE, f"{OWN_QUEUE}/{item}")
        ]
        for path, params in [*pages, *own]:
            told[f"{name} {path}"] = _plain(await browser.request("GET", path, params=params))
        address = {"datasetItemId": str(item), "annotatorId": str(writer)}
        for operation, more in ((FRAME, {}), (FRAME, address), (UNITS, {}), (UNIT, {}), (FILE, {})):
            answer = await call(browser, task_id, operation, unit=slot, role=role, **more)
            told[f"{name} {operation} {sorted(more)}"] = _plain(answer)
    return told


ROLES: dict[str, TaskRole] = {"leader": "project_leader", "his": "annotator"}
"""The roles of those who are no reviewers; ``his`` is the annotator whose answer it is."""


async def _history(
    db: AsyncSession, floor: Floor, people: dict[str, uuid.UUID]
) -> dict[str, tuple[object, object]]:
    """Return the timeline and the last actions of the unit for each account, by its role."""
    [slot] = floor.slots
    reader, told = HistoryReader(db), {}
    for name, user in people.items():
        role = (
            "project_leader" if name == "leader" else "annotator" if name == "his" else "reviewer"
        )
        viewer = await reader.viewer(floor.ready.id, user, role)
        assert viewer is not None
        told[name] = (await reader.timeline(viewer, slot), await reader.activity(viewer, [slot]))
        await db.commit()
    return told


async def _traces(db: AsyncSession) -> tuple[object, ...]:
    """Return what a draft must not leave: rows of the history and the audit, and activity."""
    await db.rollback()
    counts = [
        await db.scalar(select(func.count()).select_from(model))
        for model in (AnnotationHistoryEvent, AuditEvent)
    ]
    member = TaskMembership
    seen = await db.execute(select(member.id, member.last_activity_at).order_by(member.id))
    return (*counts, seen.all())


async def test_a_draft_changes_nothing_that_anybody_else_can_read(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """[04-02-S222] Scenario: 草稿不外溢, for a first draft, a changed one and one taken back."""
    db = account_db
    floor, jia = await _floor(client, db)
    [slot] = floor.slots
    yi, arbiter = [
        await as_reviewer(client, floor, floor.reviewers[each]) for each in (YI, ARBITER)
    ]
    writer = floor.annotators[0]
    people = {
        "yi": ("reviewer", yi.browser),
        "arbiter": ("reviewer", arbiter.browser),
        "leader": ("reviewer", floor.ready.leader),
        "his": ("annotator", writer.browser),
    }
    accounts = {
        "jia": jia.user_id,
        "yi": yi.user_id,
        "arbiter": arbiter.user_id,
        "leader": await _leader(db, floor),
        "his": await floor.user_of(writer.member),
    }
    viewer = await HistoryReader(db).viewer(floor.ready.id, jia.user_id, "reviewer")
    assert viewer is not None
    standing = await REVIEW_STANDINGS.standings(db, viewer, [slot])
    log = capture_logs(app.state.settings)
    before = (
        await _everything(floor, people),
        await _history(db, floor, accounts),
        await _traces(db),
    )

    revision = "none"
    drafts = (
        [decision(chosen="bypass", reason=MARK)],
        [decision(chosen="modify", reason=f"{MARK} again", edited=True)],
        [],
    )
    for decisions in drafts:
        saved = await jia.save(slot, *decisions, revision=revision)
        assert saved.status_code == 200, saved.text
        revision = saved.json()["data"]["revision"]
        now = (
            await _everything(floor, people),
            await _history(db, floor, accounts),
            await _traces(db),
        )
        assert now == before

    told = before[0]
    for name in people:
        assert any(each[:3] == "200" for asked, each in told.items() if asked.startswith(name))
    assert '"draft":null' in told[f"yi {UNIT} []"]
    assert told[f"yi {UNIT} []"][:3] == "200"
    assert MARK not in repr(now)
    assert MARK not in log.getvalue()
    # It is his to review before and after, so the history had no reason to change.
    assert standing[slot].reviews
    assert await REVIEW_STANDINGS.standings(db, viewer, [slot]) == standing


async def _leader(db: AsyncSession, floor: Floor) -> uuid.UUID:
    """Return the account of the project leader who is signed in."""
    member = TaskMembership
    found = await db.scalar(
        select(member.user_id).where(
            member.task_id == floor.ready.id, member.task_role == "project_leader"
        )
    )
    assert found is not None
    await db.commit()
    return found


async def test_the_comparison_sees_what_an_activity_would_leave(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """It is worth something: the last activity alone shows in the list of the members."""
    floor, jia = await _floor(client, account_db)
    people = {"leader": ("reviewer", floor.ready.leader)}
    before = await _everything(floor, people)

    member = await account_db.get_one(TaskMembership, jia.member, populate_existing=True)
    member.last_activity_at = member.created_at.replace(microsecond=0)
    await account_db.commit()

    after = await _everything(floor, people)
    assert [asked for asked, told in after.items() if told != before[asked]] == [
        f"leader /api/v1/tasks/{floor.ready.id}/task-member-overview"
    ]
