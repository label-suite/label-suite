"""What nobody learns from the numbers of a whole task (Hard Rule 6).

Covers "任務層級的數字只給審核員，也不多說" of the spec review-task-summary. The twin worlds of
``annotation_world.py`` differ in a test set, its answers and its protected fields alone: all that
is told has to be the same text in the order it came, and nothing here sorts before it compares.
The other tests mark everything that must not be told and look for the marks.
"""

import io
import json
import logging
import re
import uuid
from collections.abc import Callable, Mapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from app.modules.task.models import AnnotationRecord, AnnotationReviewUnit
from tests.support.annotation_list import (
    ITEMS,
    TASK,
    acting_path,
    exclude_slot,
    ok_data,
    pick,
    read_as,
)
from tests.support.annotation_world import (
    World,
    annotation_world,
    by_split,
    world_records,
)
from tests.support.browser import Browser
from tests.support.leak_scan import found_in, marked_file, reviewers_of, said, secrets_of
from tests.support.review_list import another, own_floor, stored
from tests.support.review_sending import really_review
from tests.support.review_summary import NEXT, OPERATIONS, SUMMARY, UNSUBMITTED, ask, told
from tests.support.review_units import add_review_draft
from tests.support.review_workspace import Reviewer, rename
from tests.support.review_world import logged_lines, set_up_review, without_now
from tests.support.task_authz import assert_status
from tests.support.task_list import set_task_cell, sign_in

pytestmark = pytest.mark.integration

CONFIG = {"field_role_map": {"text": "input", "id": "evidence"}}
LOCALES = ("zh-TW", "en")
LABEL, TEXT = "single_label", "free_text"


# --- 只差答案與切分的兩份資料集 ------------------------------------------------------------


async def _everything(world: World, names: Mapping[str, str]) -> dict[str, str]:
    """Return all the reviewer is told of the whole task, without what is random."""
    who, found = world.people["reviewer"], dict[str, str]()

    async def keep(operation: str, **how: Any) -> None:
        response = await ask(who, world.task_id, operation, **how)
        body, text = response.json(), said(response)
        for value in (str(world.task_id), body["timestamp"], body["traceId"]):
            text = text.replace(value, "-")
        for value, name in names.items():
            text = text.replace(value, name)
        text = re.sub(r'"reviewerId":"[0-9a-f-]{36}"', '"reviewerId":"-"', text)
        found[f"{operation} {how}"] = without_now(text)

    for locale in LOCALES:
        for stage in ("dry_run", "official_run", "CANARY"):
            for operation in OPERATIONS:
                await keep(operation, runType=stage, locale=locale)
        for offset in range(0, 12, 2):
            await keep(UNSUBMITTED, limit=2, offset=offset, locale=locale)
        await keep(UNSUBMITTED, limit=0, locale=locale)
    return found


async def test_two_datasets_that_differ_in_the_answers_have_the_same_summary(
    app: FastAPI, migrated_engine: AsyncEngine, caplog: pytest.LogCaptureFixture
) -> None:
    """Scenario: 只差答案與切分的資料集摘要相同, and the comparison finds a difference."""
    caplog.set_level(logging.DEBUG)
    everything: list[dict[str, str]] = []
    logged: list[list[str]] = []
    for with_test_set in (False, True):
        file = world_records(with_test_set=with_test_set)
        async with annotation_world(app, migrated_engine, file, config=CONFIG) as world:
            names = await set_up_review(world)
            caplog.clear()
            everything.append(await _everything(world, names))
            logged.append(logged_lines(caplog))
            page = ok_data(
                await ask(world.people["reviewer"], world.task_id, UNSUBMITTED, limit=100)
            )
            tests, drawn = await world.test_items(), await world.drawn()

    plain, marked = everything
    assert marked == plain
    assert logged[0] == logged[1] != []
    text = "".join(marked.values())
    assert {each[:3] for each in marked.values()} == {"200", "422"}
    for hidden in ("CANARY", "gold", "split", "train"):
        assert hidden not in text
    # Worth something: some of the entries are of the test set, in the order they were drawn.
    rows = page["items"]
    items = [row["datasetItemId"] for row in rows]
    assert 0 < len(tests & set(items)) < len(items)
    assert items == [item for item in drawn if item in items]
    ordered = [by_split(rows, tests, first=first) for first in (True, False)]
    assert all([row["datasetItemId"] for row in some] != items for some in ordered)
    # One key more on an entry of a test item alone, or one of them left out, is found as well.
    [test_item, *_] = [item for item in items if item in tests]
    given_away = {
        asked: each.replace(test_item, f'{test_item}","x":"') for asked, each in marked.items()
    }
    left_out = {asked: each.replace(test_item, "") for asked, each in marked.items()}
    assert given_away != plain
    assert left_out != plain


# --- 自己還沒送出的那一筆 ------------------------------------------------------------------


async def test_the_item_he_has_to_annotate_himself_is_not_told_of(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 自己還沒送出的那一筆不算可處理也不多說: how many units it has, how far they are
    and what they say changes not one character of where he can go on."""
    db = account_db
    jia = await own_floor(client, db, LABEL, slots=1)
    floor, [owed] = jia.floor, jia.floor.slots
    first, _ = await another(floor, owed, "王小明", jia.member, outputs=_label("positive"))
    await jia.owes(owed, "saved")
    item = str(await floor.item_of(owed))

    async def text() -> str:
        response = await ask(jia.browser, floor.ready.id, NEXT)
        assert response.status_code == 200
        body = response.json()
        whole = f"{sorted(response.headers.items())}{response.text}"
        return whole.replace(body["traceId"], "-").replace(body["timestamp"], "-")

    answers = [await text()]
    more = [
        (await another(floor, owed, name, jia.member, outputs=_label("neutral")))[0]
        for name in ("李雅婷", "陳怡")
    ]
    answers.append(await text())
    await db.execute(
        update(AnnotationRecord)
        .where(AnnotationRecord.assignment_id.in_([first, *more]))
        .values(answer_payload={"outputs": _label("negative")})
    )
    await db.commit()
    answers.append(await text())

    assert answers[0] == answers[1] == answers[2]
    data = await told(jia, NEXT)
    assert data == {
        "reviewerId": str(jia.member),
        "actionable": {"count": 0, "hasBlocked": True, "next": None},
    }
    for hidden in (item, str(first), *map(str, more), "王小明"):
        assert hidden not in answers[0]


# --- 帶記號的內容 -------------------------------------------------------------------------


def _label(label: str) -> list[dict[str, Any]]:
    return [stored(LABEL, {"paths": [[label]]})]


def _answer(label: str, text: str) -> list[dict[str, Any]]:
    return [*_label(label), stored(TEXT, {"text": text})]


async def _marked(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Reviewer, dict[str, str]]:
    """Return a reviewer among marked work, and every mark he must not find, by what it is."""
    jia = await own_floor(client, db, LABEL, TEXT, slots=6, files=[marked_file(6)])
    floor, (first, second, third, owed, drafted, gone) = jia.floor, jia.floor.slots
    other = floor.reviewers[1]
    await rename(db, other, "CANARY-REVIEWER")
    reviewed, _ = await another(
        floor, first, "CANARY-ANN", jia.member, outputs=_answer("positive", "CANARY-MINE")
    )
    bypassed = stored(TEXT, bypassed=True, reason="CANARY-BYPASS")
    mine, author = await another(
        floor, second, "CANARY-BOB", jia.member, outputs=[*_label("neutral"), bypassed]
    )
    theirs, _ = await another(
        floor, third, "CANARY-THEIRS", other, outputs=_answer("neutral", "CANARY-OTHER")
    )
    blocked, _ = await another(
        floor, owed, "CANARY-CID", jia.member, outputs=_answer("negative", "CANARY-OWED")
    )
    await jia.owes(owed, "saved")
    # Nobody submitted these two; of one there is a draft, and the other was excluded.
    drafting, _ = await another(
        floor,
        drafted,
        "CANARY-DRAFTING",
        None,
        status="saved",
        outputs=_answer("x", "CANARY-DRAFT"),
    )
    await exclude_slot(db, gone)
    await add_review_draft(db, mine, jia.member, mark="CANARY-OWN-REASON")
    await add_review_draft(db, theirs, other, mark="CANARY-REASON")
    await really_review(floor, reviewed, jia.member)
    secrets = await secrets_of(db) | await reviewers_of(db)
    secrets |= {
        name: f"CANARY-{name}"
        for name in (
            *("REVIEWER", "ANN", "MINE", "BYPASS", "BOB", "THEIRS", "OTHER", "CID", "OWED"),
            *("DRAFTING", "DRAFT", "OWN-REASON", "REASON"),
        )
    }
    secrets |= {
        "a unit of another": str(theirs),
        "a unit he has reviewed": str(reviewed),
        "a unit he cannot review yet": str(blocked),
        "a draft": str(drafting),
        "the item he owes": str(await floor.item_of(owed)),
        "an excluded item": str(await floor.item_of(gone)),
        "an account": str(await floor.user_of(author)),
        "his own account": str(jia.user_id),
        "another reviewer": str(other),
        "a mail": "@example.com",
    }
    # Where he goes on names himself and whose work the next unit is.
    said_so = {str(jia.member), str(author)}
    return jia, {name: each for name, each in secrets.items() if each not in said_so}


async def test_only_the_numbers_are_told_and_nothing_is_logged(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenario: 任務摘要找不到不該說的: bodies, headers and logs, with every kind of refusal."""
    jia, secrets = await _marked(client, account_db)
    who, task_id = jia.browser, jia.floor.ready.id
    outsider = await sign_in(client, account_db, "outsider@example.com")
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)

    responses = [
        await ask(each, task_id, operation, locale=locale, **more)
        for operation in OPERATIONS
        for locale in LOCALES
        for each, more in (
            (who, {}),
            (who, {"runType": "official_run"}),
            (who, {"runType": "typed-by-him"}),
            (who, {"limit": "1", "offset": "1", "reviewerId": "typed-by-him"}),
            (outsider, {}),
            (Browser(client), {}),
        )
    ]
    responses.append(await ask(who, task_id, UNSUBMITTED, limit="typed-by-him"))
    numbers = await told(jia)
    lost = uuid.UUID(secrets["a unit he cannot review yet"])
    unit = AnnotationReviewUnit
    await account_db.execute(delete(unit).where(unit.assignment_id == lost))
    await account_db.commit()
    responses.append(await ask(who, task_id, SUMMARY))
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    responses += [await ask(who, task_id, operation) for operation in OPERATIONS]

    assert {each.status_code for each in responses} == {200, 401, 403, 404, 422, 500}
    everything = "\n".join(said(each) for each in responses)
    assert found_in(everything, secrets) == []
    assert "typed-by-him" not in everything
    names = ("itemCount", "unitCount", "pendingCount", "disputedCount", "unsubmittedItemCount")
    assert [numbers[name] for name in names] == [6, 4, 3, 1, 1]
    platform = log.getvalue() + "\n".join(
        f"{r.getMessage()} {r.args} {r.exc_text or ''}"
        for r in caplog.records
        if not r.name.startswith("httpx")
    )
    assert "a submitted slot has no review unit" in platform
    marks = {name: secret for name, secret in secrets.items() if "CANARY" in secret}
    assert found_in(platform, marks, hints=False) == []
    assert "typed-by-him" not in platform


async def test_an_annotator_gets_none_of_the_numbers(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 任務摘要找不到不該說的, the last part: not from here, and nothing new at home."""
    jia, _ = await _marked(client, account_db)
    floor, task_id = jia.floor, jia.floor.ready.id
    browser = floor.annotators[0].browser

    refused = [
        await ask(browser, task_id, operation, role=role)
        for operation in OPERATIONS
        for role in ("reviewer", "annotator")
    ]
    pages = [
        ok_data(await read_as(browser, task_id, "annotator", TASK, runType="dry_run")),
        ok_data(await read_as(browser, task_id, "annotator", ITEMS, runType="dry_run")),
        ok_data(
            await browser.request(
                "GET",
                acting_path(task_id, "annotator", "annotation-workspace"),
                params={"runType": "dry_run"},
            )
        ),
        await pick(browser),
    ]

    for response in refused:
        assert_status(response, 404, "NOT_FOUND")
    keys = set(re.findall(r'"(\w+)":', json.dumps(pages)))
    assert "itemCount" in keys
    assert not keys & {
        *("unitCount", "pendingCount", "disputedCount", "coverageRate", "isCompleted"),
        *("unsubmittedItemCount", "agreement", "actionable", "hasBlocked", "runId"),
    }


@pytest.mark.parametrize("operation", OPERATIONS)
async def test_a_mark_in_an_answer_would_be_found(
    client: httpx.AsyncClient, account_db: AsyncSession, operation: str
) -> None:
    """The check above is worth something: a secret in the body or a header of any of them shows."""
    jia, secrets = await _marked(client, account_db)

    async def give_away(response: httpx.Response) -> None:
        response.headers["X-Trace"] = secrets["OWED"]

    client.event_hooks["response"].append(give_away)
    response = await ask(jia.browser, jia.floor.ready.id, operation)

    assert found_in(said(response), secrets) == ["OWED"]
