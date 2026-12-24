"""What an annotator last did with each item (spec annotation-list 「處理狀況只有自己的最後動作與
時間」; spec 04-01 §處理狀況).

Which event somebody may know about is decided and tested in the history
(``test_history_activity.py``). Here is what the list makes of it: the response is searched for
everything another person did, before and after the round is revealed.
"""

import uuid
from datetime import datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.history_types import WorkTiming
from app.modules.task.models import AnnotationRecord, TaskAnnotationAssignment
from tests.support.annotation_list import DRAFT, SENT, member_of, work_on
from tests.support.annotation_writes import Action, Desk, add_desk, label, served_at
from tests.support.history import AT, Person, add_event, add_person, add_slot_on, minutes
from tests.support.leak_scan import sent_statements
from tests.support.listed_task import CALLER, Listed
from tests.support.publications import add_ready_task
from tests.support.registration import masked
from tests.support.task_list import Role, sign_in, user_id_of
from tests.support.trial_rounds import RoundRow, add_official_run, add_trial_round

pytestmark = pytest.mark.integration

TIMED = WorkTiming(started_at=minutes(-7), lead_time_ms=734_173)


class Scene:
    """A task somebody annotates together with others."""

    def __init__(self, db: AsyncSession, listed: Listed, me: Person) -> None:
        self.db, self.listed, self.me = db, listed, me

    @property
    def task_id(self) -> uuid.UUID:
        return self.listed.task.id

    async def round(self, items: int, *, ended: bool = False) -> RoundRow:
        return await add_trial_round(
            self.db, self.task_id, ended=ended, holders=[self.me.membership_id] * items
        )

    async def last(self, **params: str) -> list[tuple[str | None, str | None]]:
        """Return the last action and its time of each row, in list order."""
        rows = (await self.listed.page(**params))["items"]
        return [(row["lastAction"], row["lastActivityAt"]) for row in rows]


@pytest.fixture
async def scene(client: httpx.AsyncClient, account_db: AsyncSession) -> Scene:
    task = await add_ready_task(client, account_db, status="dry_run_in_progress")
    browser = await sign_in(client, account_db, CALLER, Role(task.id, "annotator"))
    member = await member_of(account_db, task.id, CALLER)
    me = Person(await user_id_of(account_db, CALLER), "me", member, "annotator")
    return Scene(account_db, Listed(task, browser, member), me)


def _sent(at: datetime) -> str:
    return at.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _list_of(desk: Desk) -> Listed:
    """Return the list of the annotator who writes at the desk."""
    return Listed(desk.mine.task, desk.mine.browser, desk.mine.member)


async def _written_at(
    app: FastAPI, desk: Desk, at: datetime, action: Action, answer: str = "positive"
) -> None:
    """Save or submit an answer to the first item at this time, as the product does."""
    with served_at(app, lambda: at):
        await desk.wrote(action, label(answer))


async def test_the_time_somebody_spent_is_not_told(scene: Scene) -> None:
    """[04-01-S91] Scenario: 標記員看不到累計耗時."""
    run = await scene.round(1)
    await work_on(scene.db, scene.task_id, run, [SENT])
    await add_event(scene.db, run.slots[0], scene.me, "draft_saved", "d", timing=TIMED)
    await add_event(scene.db, run.slots[0], scene.me, "submitted", "s", timing=TIMED)

    response = await scene.listed.ask()

    [row] = response.json()["data"]["items"]
    assert set(row) == {
        *("datasetItemId", "sampleId", "status", "submittedAt"),
        *("summary", "lastAction", "lastActivityAt"),
    }
    assert "734173" not in response.text
    assert _sent(minutes(-7)) not in response.text


async def test_the_last_action_comes_from_the_history(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """[04-01-S92] Scenario: 處理狀況由歷程推導: really submitted, and again the day after."""
    desk = await add_desk(client, account_db)
    first, again = AT, AT + timedelta(hours=23)
    await _written_at(app, desk, first, "submission", "positive")
    await _written_at(app, desk, again, "submission", "negative")

    [row] = (await _list_of(desk).page())["items"]

    assert (row["lastAction"], row["lastActivityAt"]) == ("submitted", _sent(again))
    assert (row["status"], row["submittedAt"]) == ("submitted", _sent(first))


async def test_at_the_same_time_the_one_written_last_counts(scene: Scene) -> None:
    """[04-01-S93] Scenario: 同時戳取最後寫入."""
    run = await scene.round(2)
    for slot, actions in zip(
        run.slots, (("draft_saved", "submitted"), ("submitted", "draft_saved")), strict=True
    ):
        for action in actions:
            await add_event(scene.db, slot, scene.me, action, action)

    assert [action for action, _ in await scene.last()] == ["submitted", "draft_saved"]


@pytest.mark.parametrize("stage", ["before the round is revealed", "after", "official run"])
async def test_a_review_changes_nothing_of_the_row(scene: Scene, stage: str) -> None:
    """[04-01-S105][04-01-S107] Scenarios: 試標未揭露時只看得到自己的事件; 揭露後與正式標記也只
    看得到自己的動作."""
    run = await scene.round(1, ended=stage != "before the round is revealed")
    run_type = "dry_run"
    if stage == "official run":
        run_type = "official_run"
        run = await add_official_run(
            scene.db, scene.task_id, round_id=run.round_id, holders=[scene.me.membership_id]
        )
    await work_on(scene.db, scene.task_id, run, [SENT])
    await add_event(scene.db, run.slots[0], scene.me, "submitted", "mine", at=AT)
    task = str(scene.task_id)
    before = masked(await scene.listed.ask(runType=run_type), task)

    reviewer = await add_person(scene.db, scene.task_id, "reviewer")
    leader = await add_person(scene.db, scene.task_id, "project_leader")
    for number, (person, action) in enumerate(
        ((reviewer, "accepted"), (reviewer, "modified"), (leader, "exception_resolved")), start=1
    ):
        await add_event(
            scene.db, run.slots[0], person, action, action, at=minutes(number), timing=TIMED
        )

    after = await scene.listed.ask(runType=run_type)
    assert masked(after, task) == before
    assert await scene.last(runType=run_type) == [("submitted", _sent(AT))]
    assert "CANARY" not in after.text


async def test_nobody_elses_work_on_the_item_shows(scene: Scene) -> None:
    """[04-01-S106] Scenario: 看不到別的標記員的事件: another slot, and the holder before."""
    other = await add_person(scene.db, scene.task_id, "annotator")
    mine, his = scene.me.membership_id, other.membership_id
    run = await add_trial_round(scene.db, scene.task_id, holders=[mine, his])
    beside = await add_slot_on(scene.db, run.slots[0], his)
    await work_on(scene.db, scene.task_id, run, [DRAFT, SENT])
    await add_event(scene.db, run.slots[0], scene.me, "draft_saved", "mine", at=AT)
    await add_event(scene.db, beside, other, "submitted", "his", at=minutes(9))
    await add_event(scene.db, run.slots[1], other, "draft_saved", "before", at=minutes(5))
    await _give_to(scene.db, run.slots[1], mine)

    page = await scene.listed.page()

    assert [(row["status"], row["lastAction"], row["lastActivityAt"]) for row in page["items"]] == [
        ("saved", "draft_saved", _sent(AT)),
        ("pending", None, None),
    ]


async def _give_to(db: AsyncSession, slot_id: uuid.UUID, member: uuid.UUID) -> None:
    """Hand a slot over: the work of the one before is abandoned."""
    await db.execute(
        update(AnnotationRecord)
        .where(AnnotationRecord.assignment_id == slot_id)
        .values(status="abandoned", submitted_at=None, abandoned_at=AT)
    )
    await db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id == slot_id)
        .values(assignee_membership_id=member)
    )
    await db.commit()


async def test_a_draft_and_an_item_nobody_touched(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """[04-01-S111][04-01-S112] Scenarios: 只存過草稿, really saved; 還沒被動過的那一列."""
    desk = await add_desk(client, account_db, texts=["one", "two"])
    await _written_at(app, desk, AT, "draft")

    rows = (await _list_of(desk).page())["items"]

    told = [
        (row["status"], row["submittedAt"], row["lastAction"], row["lastActivityAt"])
        for row in rows
    ]
    assert told == [("saved", None, "draft_saved", _sent(AT)), ("pending", None, None, None)]


async def test_the_statements_do_not_follow_the_rows(scene: Scene, app: FastAPI) -> None:
    """The actions take three more statements for a page, however long it is."""
    run = await scene.round(30)
    for slot in run.slots[::3]:
        await add_event(scene.db, slot, scene.me, "draft_saved", "d")
    counts = []
    for limit in (1, 30):
        with sent_statements(app.state.engine.sync_engine) as sent:
            await scene.listed.page(limit=limit)
        counts.append((len(sent), sum("annotation_history_event" in each for each in sent)))

    assert counts[0][1] == counts[1][1] == 1
    # The public content of 30 items is read in two parts.
    assert counts[1][0] - counts[0][0] <= 1


async def _events_returned(scene: Scene, engine: AsyncEngine, sent: Engine) -> int:
    """Return how many events the database hands over for his list, statement by statement."""
    seen: list[tuple[str, Any]] = []

    def record(_conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        if "annotation_history_event" in statement:
            seen.append((statement, parameters))

    event.listen(sent, "before_cursor_execute", record)
    await scene.listed.page()
    event.remove(sent, "before_cursor_execute", record)
    ((statement, parameters),) = seen
    async with engine.connect() as conn:
        rows = (await conn.exec_driver_sql(statement, parameters)).all()
    return len([row for row in rows if row[0] is not None])


async def test_what_others_did_to_his_items_is_not_even_read(
    scene: Scene, app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """However much a former annotator and a reviewer did, the database returns as many events."""
    work = await scene.round(2)
    reviewer = await add_person(scene.db, scene.task_id, "reviewer")
    former = await add_person(scene.db, scene.task_id, "annotator")
    for slot in work.slots:
        await add_event(scene.db, slot, former, "draft_saved", "former")
        await add_event(scene.db, slot, scene.me, "submitted", "mine")
    before = await scene.last()
    sent = app.state.engine.sync_engine
    assert await _events_returned(scene, migrated_engine, sent) == 2

    for number in range(40):
        actor, action = (former, "draft_saved") if number % 2 else (reviewer, "modified")
        await add_event(scene.db, work.slots[0], actor, action, f"hidden {number}")

    assert await scene.last() == before
    assert await _events_returned(scene, migrated_engine, sent) == 2
