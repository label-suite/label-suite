"""What nobody can learn from the annotation workspace (Hard Rule 6).

Spec annotation-workspace-access "只差受保護內容的樣本回應相同". Two worlds of
``tests/support/annotation_world.py`` differ in nothing but a test set, and two items of one
world in nothing but which of them is a test item: whatever the workspace says about that must
show as a difference between answers, byte by byte and in the order they came. Nothing here sorts
before it compares. The last tests mark everything that is not for an annotator and look for it.
"""

import io
import json
import logging
import uuid
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from app.modules.account.models import User
from app.modules.task.item_fields import content_columns, item_fields
from app.modules.task.models import TaskMembership
from app.modules.task.repository import AnnotatorShareRepository
from app.modules.task.service import ShareKey
from tests.factories.accounts import add_user
from tests.factories.datasets import CANARIES, SourceFile, source_file
from tests.factories.tasks import add_membership
from tests.support.annotation_list import SENT, member_of, ok_data, set_config
from tests.support.annotation_work import WorkRun, add_record
from tests.support.annotation_workspace import (
    FRAME,
    QUEUE,
    Workspace,
    add_workspace,
    part_path,
    save_guideline,
)
from tests.support.annotation_world import (
    RECORDS,
    SPARE,
    STAGES,
    World,
    annotation_world,
    by_split,
    world_records,
)
from tests.support.browser import Browser
from tests.support.frozen_settings import settings_of
from tests.support.leak_scan import found_in, marked_file, said, secrets_of
from tests.support.task_list import Role, set_task_cell, sign_in
from tests.support.trial_rounds import SEED, RoundRow, add_trial_round

pytestmark = pytest.mark.integration

LOCALES = ("zh-TW", "en")
PAGE = 5
CONFIG = {"field_role_map": {"text": "input", "id": "evidence"}}
ANNOTATORS = ("annotator", "leader who annotates")
UNKNOWN = uuid.UUID(int=1279)

type Told = dict[str, str]


def _plain(response: httpx.Response, task_id: uuid.UUID) -> str:
    """Return all a response says, with the task, the time and the trace made the same."""
    body = response.json()
    text = said(response)
    for value in (str(task_id), body["timestamp"], body["traceId"]):
        text = text.replace(value, "-")
    return text


async def _told(world: World, person: str) -> Told:
    """Return everything the workspace answers a person, by what was asked, refusals too."""
    items = await world.drawn()
    asked: list[tuple[str, dict[str, Any]]] = []
    for stage in STAGES:
        asked.append((FRAME, {"runType": stage}))
        asked += [(FRAME, {"runType": stage, "datasetItemId": item}) for item in items]
        asked += [
            (QUEUE, {"runType": stage, "limit": PAGE, "offset": offset})
            for offset in range(0, RECORDS + PAGE, PAGE)
        ]
        asked += [(f"{QUEUE}/{item}", {"runType": stage}) for item in [*items, str(UNKNOWN)]]
    asked += [(FRAME, {}), (QUEUE, {"runType": "dry_run", "limit": 0}), (f"{QUEUE}/{items[0]}", {})]
    told = {}
    for locale in LOCALES:
        for part, params in asked:
            response = await world.people[person].request(
                "GET",
                part_path(world.task_id, part),
                params=params,
                headers={"Accept-Language": locale},
            )
            told[f"{locale} {part} {params}"] = _plain(response, world.task_id)
    return told


async def _queue(world: World) -> list[dict[str, Any]]:
    """Return the annotator's whole left column, page by page, as it came."""
    found: list[dict[str, Any]] = []
    while True:
        page = ok_data(
            await world.people["annotator"].request(
                "GET",
                part_path(world.task_id, QUEUE),
                params={"runType": "dry_run", "limit": PAGE, "offset": len(found)},
            )
        )
        found += page["items"]
        if page["nextOffset"] is None:
            return found


async def _question(world: World, item: str) -> dict[str, Any]:
    response = await world.people["annotator"].request(
        "GET", part_path(world.task_id, f"{QUEUE}/{item}"), params={"runType": "dry_run"}
    )
    return ok_data(response)


async def test_a_task_with_a_test_set_reads_like_one_without(
    app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """[04-02-S313] Scenarios: 哪一個角色都看不出測試集, for (1) an annotator and (4) one who also
    leads the task; 有沒有測試集的兩個任務讀起來逐字相同; 比對真的抓得到差異."""
    without = annotation_world(
        app, migrated_engine, world_records(with_test_set=False), config=CONFIG
    )
    async with without as plain:
        usual = {person: await _told(plain, person) for person in ANNOTATORS}
        usual_rows = await _queue(plain)
        assert await plain.test_items() == set()
    with_one = annotation_world(
        app, migrated_engine, world_records(with_test_set=True), config=CONFIG
    )
    async with with_one as marked:
        told = {person: await _told(marked, person) for person in ANNOTATORS}
        rows, drawn, tests = await _queue(marked), await marked.drawn(), await marked.test_items()
        await _leads_no_more(marked)
        assert await _told(marked, "leader who annotates") == told["leader who annotates"]

    assert told == usual
    assert told["leader who annotates"] == told["annotator"]
    assert [row["datasetItemId"] for row in rows] == drawn
    assert [row["position"] for row in rows] == list(range(1, RECORDS + 1))
    assert 0 < len(tests & set(drawn)) < RECORDS
    answers = "".join(told["annotator"].values())
    assert {each[:3] for each in told["annotator"].values()} == {"200", "404", "422"}
    assert "公開的文字" in answers
    assert "ASP-001" in answers
    # The comparison is worth something: an order by the split and one more key both fail it.
    for first in (True, False):
        given_away = by_split(rows, tests, first=first)
        assert given_away != usual_rows
        assert [row["datasetItemId"] for row in given_away] != drawn
    assert _with_one_more_key(told["annotator"], tests) != usual["annotator"]


async def _leads_no_more(world: World) -> None:
    await world.db.execute(
        update(TaskMembership)
        .where(
            TaskMembership.task_id == world.task_id,
            TaskMembership.task_role == "project_leader",
        )
        .values(membership_status="removed")
    )
    await world.db.commit()


def _with_one_more_key(told: Told, tests: set[str]) -> Told:
    """Return the answers as they would be if only a test item's question had another key."""
    return {
        name: text.replace('"fields":', '"note":null,"fields":')
        if any(f"/{item} " in name for item in tests)
        else text
        for name, text in told.items()
    }


# --- 同一個任務裡的兩筆 -----------------------------------------------------------------


@dataclass(frozen=True)
class Twins:
    """What the workspace says about items whose public halves are the same."""

    questions: Mapping[str, dict[str, Any]]
    rows: Sequence[dict[str, Any]]

    def alike(self) -> bool:
        """Whether nothing but the identifier and the place tells one item from another."""
        questions = [json.dumps({**each, "datasetItemId": "-"}) for each in self.questions.values()]
        rows = [json.dumps({**row, "datasetItemId": "-", "position": 0}) for row in self.rows]
        return len(set(questions)) == len(set(rows)) == 1

    def in_list_order(self, drawn: Sequence[str]) -> bool:
        """Whether the rows came in the order the run was drawn in."""
        return [row["datasetItemId"] for row in self.rows] == list(drawn)


def _twin_records() -> SourceFile:
    return source_file(
        [
            {
                "text": "一樣的文字",
                "ref": {"note": [1, "x"]},
                "split": "test" if number % 3 == 0 else "train",
                "gold": f"CANARY-ANSWER-{number}",
                "CANARY-person": f"CANARY-PERSON-{number}",
            }
            for number in range(RECORDS + SPARE)
        ],
        public=["text", "ref"],
        split=["split"],
        answer=["gold"],
        other=["CANARY-person"],
        outcome="sensitive_fields_protected",
    )


async def test_two_items_that_differ_in_what_is_protected_read_alike(
    app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """Scenarios: 同一個任務裡只差受保護內容的兩筆; 比對真的抓得到差異."""
    config = {"field_role_map": {"text": "input", "ref": "evidence"}}
    async with annotation_world(
        app, migrated_engine, _twin_records(), config=config, worked=False
    ) as world:
        drawn, tests = await world.drawn(), await world.test_items()
        twins = Twins({item: await _question(world, item) for item in drawn}, await _queue(world))

    assert 0 < len(tests & set(drawn)) < RECORDS
    assert twins.alike()
    assert twins.in_list_order(drawn)
    assert "CANARY" not in repr(twins)
    [first, *_] = tests & set(drawn)
    one_more_key = {**twins.questions[first], "note": None}
    assert not Twins({**twins.questions, first: one_more_key}, twins.rows).alike()
    for front in (True, False):
        ordered = Twins(twins.questions, by_split(twins.rows, tests, first=front))
        assert not ordered.in_list_order(drawn)


# --- 每一種不提供的內容都帶記號 ---------------------------------------------------------

STAGE_ITEMS = 734_173_417
"""How many items the stage says it has; long enough never to be part of an identifier."""
WORK = "CANARY-WORK"


async def _secrets(db: AsyncSession, run: RoundRow, other: TaskMembership) -> dict[str, str]:
    """Return every string the workspace must not say, by what it is."""
    return await secrets_of(db) | {
        "work": WORK,
        "other name": "CANARY-OTHER-NAME",
        "other mail": "CANARY-other@example.com",
        "reviewers' guideline": "CANARY-REVIEWERS",
        "setting": "CANARY-SETTING",
        "seed": SEED,
        "stage": str(STAGE_ITEMS),
        "other member": str(other.id),
        "other account": str(other.user_id),
        **{f"assignment {number}": str(slot) for number, slot in enumerate(run.slots)},
        "run": str(run.run_id),
        "cycle": str(run.cycle_id),
    }


async def _ask_everything(
    mine: Workspace, parts: Sequence[str], strangers: Sequence[Browser]
) -> list[httpx.Response]:
    """Read every part in both languages, ask wrongly, and ask as somebody without the role."""
    responses = [await mine.ask(part, locale=each) for part in parts for each in LOCALES]
    responses += [await mine.ask(part, runType="CANARY-stage") for part in parts]
    responses += [
        await mine.ask(QUEUE, limit=0, split="test"),
        await mine.ask(FRAME, datasetItemId=str(mine.task.items[1])),
        await mine.ask(f"{QUEUE}/{mine.task.items[1]}"),
        await mine.ask(f"{QUEUE}/{CANARIES['answer']}"),
    ]
    for browser in strangers:
        responses += [
            await browser.request(
                "GET", part_path(mine.task.id, part), params={"runType": "dry_run"}
            )
            for part in parts
        ]
    return responses


async def test_an_annotator_reads_no_answer_wherever_they_ask(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """[05-03-S22] Scenario: 標記員讀不到答案: every answer, refusal and line of the log."""
    db = account_db
    mine = await add_workspace(client, db, [marked_file(6)], annotators=0)
    task_id = mine.task.id
    user = await add_user(db, email="CANARY-other@example.com", plain=None)
    await db.execute(update(User).where(User.id == user.id).values(name="CANARY-OTHER-NAME"))
    other = await add_membership(db, task_id=task_id, user_id=user.id)
    await save_guideline(db, task_id, annotator="Read it.", reviewer="CANARY-REVIEWERS")
    await set_config(db, task_id, sampling={"note": "CANARY-SETTING"})
    run = await add_trial_round(
        db, task_id, item_count=STAGE_ITEMS, holders=[mine.member, other.id] * 3
    )
    work = WorkRun(task_id, run.cycle_id, run.run_id)
    for slot, member in zip(run.slots, [mine.member, other.id], strict=False):
        await add_record(db, work, slot, member, SENT, answer=WORK)
    outsider = await sign_in(client, db, "outsider@example.com")
    secrets = await _secrets(db, run, other)
    theirs = {f"other item {n}": str(item) for n, item in enumerate(mine.task.items[1::2])}
    parts = [FRAME, QUEUE, *(f"{QUEUE}/{item}" for item in mine.task.items[::2])]
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)

    responses = await _ask_everything(mine, parts, [outsider, Browser(client)])
    await set_task_cell(matrix_db, "annotator", "annotation.annotate", False)
    responses += [await mine.ask(part) for part in parts]

    assert {each.status_code for each in responses} == {200, 401, 403, 404, 422}
    told = "\n".join(said(each) for each in responses)
    assert found_in(told, secrets | theirs) == []
    assert "CANARY" not in told
    logged = log.getvalue() + "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
    # The one mark a log may hold is the item a request itself asked for in its path.
    logged = logged.replace(f"{QUEUE}/{CANARIES['answer']}", "")
    marked = {name: secret for name, secret in secrets.items() if "CANARY" in secret}
    assert found_in(logged, marked, hints=False) == []


async def test_no_object_behind_an_answer_prints_its_content(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """A traceback prints objects, and a log keeps it."""
    mine = await add_workspace(client, account_db)
    run = await add_trial_round(account_db, mine.task.id, holders=[mine.member])
    columns = content_columns(settings_of({"CANARY-column": "input"}))

    printed = repr(
        [
            await AnnotatorShareRepository(account_db).page(
                ShareKey(mine.member, run.run_id), None, 100, 0
            ),
            columns,
            item_fields(columns, {"CANARY-column": ["CANARY-value"]}),
        ]
    )

    assert "CANARY" not in printed


# --- 網址參數不能建立身分 ---------------------------------------------------------------


async def test_naming_somebody_in_the_address_gives_nothing_of_theirs(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-02-S46] Scenario: 網址參數不能建立身分."""
    db = account_db
    mine = await add_workspace(client, db)
    task_id, items = mine.task.id, mine.task.items
    browser = await sign_in(client, db, "b@example.com", Role(task_id, "annotator"))
    theirs = Workspace(mine.task, browser, await member_of(db, task_id, "b@example.com"))
    nobody = await sign_in(client, db, "c@example.com")
    await add_trial_round(db, task_id, holders=[mine.member, theirs.member, mine.member])
    named = {
        "annotator_id": str(theirs.member),
        "annotatorId": str(theirs.member),
        "reviewer_id": str(mine.task.reviewers[0]),
        "role": "reviewer",
    }

    for part in (FRAME, QUEUE, f"{QUEUE}/{items[0]}"):
        usual, asked = await mine.ask(part), await mine.ask(part, **named)
        assert ok_data(asked) == ok_data(usual)
        refused = await nobody.request(
            "GET", part_path(task_id, part), params={"runType": "dry_run", **named}
        )
        assert (refused.status_code, refused.json()["data"]) == (404, None)
    assert (await mine.ask(f"{QUEUE}/{items[1]}", **named)).status_code == 404
    assert (await mine.frame(items[1], **named))["currentItem"]["datasetItemId"] == str(items[0])
    assert (await theirs.queue())["total"] == 1
