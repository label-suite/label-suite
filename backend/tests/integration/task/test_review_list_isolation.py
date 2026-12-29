"""What nobody learns from a reviewer's list, and who gets nothing of it (Hard Rule 6).

Covers "審核員的清單只給審核員，而且不說的都不在" of the spec review-unit-list. The twin worlds of
``annotation_world.py`` differ in a test set, its answers and its protected fields alone, and all a
reviewer is told has to be the same text in the order it came: nothing here sorts before it
compares. The other test marks everything that is not for him and looks for the marks.
"""

import io
import logging
import re
from collections.abc import Callable, Iterator, Mapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import Settings
from tests.support.annotation_list import ITEMS, acting_path, ok_data
from tests.support.annotation_world import World, annotation_world, by_split, world_records
from tests.support.browser import Browser
from tests.support.leak_scan import found_in, marked_file, reviewers_of, said, secrets_of
from tests.support.review_list import ITEM, UNITS, ZONE, another, ask, own_floor, stored
from tests.support.review_sending import really_review
from tests.support.review_units import add_review_draft
from tests.support.review_workspace import Reviewer, rename
from tests.support.review_world import set_up_review, units_of_run, without_now
from tests.support.task_list import set_task_cell, sign_in

pytestmark = pytest.mark.integration

CONFIG = {"field_role_map": {"text": "input", "id": "evidence"}}
LOCALES = ("zh-TW", "en")
LABEL, TEXT = "single_label", "free_text"
STATES = (None, "pending", "disputed", "finalized")
TYPED = ("公開的文字", "公開的文字 7", "ASP-00", "人 ", "審", "finalized", "2026-12", "7")
NOT_THERE = ("CANARY-ANSWER", "gold", "split", "train", "positive")


def _questions(typed: tuple[str, ...], *, limit: int = 4) -> Iterator[dict[str, Any]]:
    """Yield every filter, search, page and language of the list."""
    for locale in LOCALES:
        for state in STATES:
            for offset in (0, limit, 2 * limit):
                yield {"state": state, "limit": limit, "offset": offset, "locale": locale}
            for word in typed:
                yield {"state": state, "search": word, "timeZone": ZONE, "locale": locale}


# --- 只差答案與切分的兩份資料集 ------------------------------------------------------------

type Told = dict[str, str]


async def _told(world: World, names: Mapping[str, str]) -> Told:
    """Return all the reviewer is told of his list, without what is random."""
    who, told = world.people["reviewer"], dict[str, str]()

    async def keep(operation: str, **how: Any) -> None:
        response = await ask(who, world.task_id, operation, **how)
        body, text = response.json(), said(response)
        for value in (str(world.task_id), body["timestamp"], body["traceId"]):
            text = text.replace(value, "-")
        for value, name in names.items():
            text = text.replace(value, name)
        told[f"{operation} {how}"] = without_now(text)

    for how in _questions(TYPED + NOT_THERE):
        await keep(UNITS, **how)
    for locale in LOCALES:
        await keep(UNITS, runType="official_run", locale=locale)
        await keep(UNITS, limit=0, locale=locale)
        for item in (*await world.drawn(), "CANARY"):
            await keep(ITEM, item=item, locale=locale)
    return told


_ID = re.compile(r"[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}")
_DURATION = re.compile(r"(?i)(duration\w*[=:] ?)[0-9.]+")


def _logged(caplog: pytest.LogCaptureFixture) -> list[str]:
    """Return every line the platform logged, in order, without what is random; and forget them."""
    lines = [
        f"{r.levelname} {r.name} {r.getMessage()} {r.exc_text or ''}"
        for r in caplog.records
        if r.name.startswith("app")
    ]
    caplog.clear()
    return [_DURATION.sub(r"\1-", _ID.sub("<id>", line)) for line in lines]


def _hold_against_each_other(
    plain: list[str], marked: list[str], caplog: pytest.LogCaptureFixture
) -> None:
    """Assert that both logs are the same, and that a mark without a canary would show."""
    assert len(plain) > 100
    assert marked == plain
    caplog.clear()
    logging.getLogger("app.modules.task.service.review_list").info("listed is_test=%s", True)
    [given_away] = _logged(caplog)
    assert "is_test=True" in given_away
    assert [*marked, given_away] != plain


async def _rows(world: World) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = ok_data(
        await ask(world.people["reviewer"], world.task_id, limit=100)
    )["items"]
    return rows


async def test_two_datasets_that_differ_in_the_answers_have_the_same_list(
    app: FastAPI, migrated_engine: AsyncEngine, caplog: pytest.LogCaptureFixture
) -> None:
    """只差答案與切分的資料集清單相同, the log as well, and both comparisons find a difference."""
    caplog.set_level(logging.DEBUG)
    told: list[Told] = []
    logged: list[list[str]] = []
    for with_test_set in (False, True):
        file = world_records(with_test_set=with_test_set)
        async with annotation_world(app, migrated_engine, file, config=CONFIG) as world:
            names = await set_up_review(world)
            caplog.clear()
            told.append(await _told(world, names))
            logged.append(_logged(caplog))
            rows, tests, drawn = await _rows(world), await world.test_items(), await world.drawn()
            units = [str(slot) for slot, _, _ in await units_of_run(world.db)]

    plain, marked = told
    assert marked == plain
    _hold_against_each_other(*logged, caplog)
    assert {each[:3] for each in marked.values()} == {"200", "404", "409", "422"}
    everything = "".join(marked.values())
    for shown in ("公開的文字", "ASP-0", "positive", '"review":null', "人 "):
        assert shown in everything
    for hidden in ("CANARY", "gold", "split", "train"):
        assert hidden not in everything
    # Worth something: some of his rows are of the test set and some are not, in the drawn order.
    items = [row["datasetItemId"] for row in rows]
    assert 0 < len(tests & set(items)) < len(set(items))
    assert [item for item in drawn if item in items] == list(dict.fromkeys(items))
    assert [row["unitId"] for row in rows] == [unit for unit in units if unit in str(rows)]
    ordered = [by_split(rows, tests, first=first) for first in (True, False)]
    assert any([row["datasetItemId"] for row in some] != items for some in ordered)
    # One key more on the rows of a test item alone is found as well.
    given_away = {
        asked: re.sub(
            r'("datasetItemId":"([0-9a-f-]{36})")',
            lambda found: found[1] + (',"note":null' if found[2] in tests else ""),
            text,
        )
        for asked, text in marked.items()
    }
    assert given_away != plain


# --- 帶記號的內容 -------------------------------------------------------------------------


def _answer(label: str, text: str) -> list[dict[str, Any]]:
    return [stored(LABEL, {"paths": [[label]]}), stored(TEXT, {"text": text})]


async def _marked(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Reviewer, dict[str, str]]:
    """Return a reviewer among marked work, and every mark he must not find, by what it is."""
    jia = await own_floor(client, db, LABEL, TEXT, slots=4, files=[marked_file(6)])
    floor, (first, second, third, owed) = jia.floor, jia.floor.slots
    other = floor.reviewers[1]
    await rename(db, other, "CANARY-REVIEWER")
    mine, author = await another(
        floor, first, "王小明", jia.member, outputs=_answer("positive", "shown answer")
    )
    bypassed = stored(TEXT, bypassed=True, reason="CANARY-BYPASS")
    settled, _ = await another(
        floor, second, "李雅婷", jia.member, outputs=[_answer("neutral", "")[0], bypassed]
    )
    theirs, _ = await another(
        floor, second, "CANARY-THEIRS", other, outputs=_answer("neutral", "CANARY-NOT-LISTED")
    )
    drafted, _ = await another(
        floor,
        first,
        "CANARY-DRAFTING",
        None,
        status="saved",
        outputs=_answer("neutral", "CANARY-DRAFT"),
    )
    await another(floor, owed, "陳怡", jia.member, outputs=_answer("negative", "CANARY-OWED"))
    await jia.owes(owed, "saved")
    await add_review_draft(db, mine, jia.member, mark="CANARY-OWN-REASON")
    await add_review_draft(db, theirs, other, mark="CANARY-REASON")
    await really_review(jia.floor, settled, jia.member, settled=True)
    lonely, _ = await another(
        floor, third, "CANARY-ELSEWHERE", other, outputs=_answer("neutral", "x")
    )
    secrets = await secrets_of(db) | await reviewers_of(db)
    secrets |= {
        name: f"CANARY-{name}"
        for name in (
            *("REVIEWER", "BYPASS", "THEIRS", "NOT-LISTED", "DRAFT", "DRAFTING", "OWED"),
            *("OWN-REASON", "REASON", "ELSEWHERE"),
        )
    }
    secrets |= {
        "a unit of another": str(theirs),
        "a lonely unit": str(lonely),
        "a draft": str(drafted),
        "an account": str(await floor.user_of(author)),
        "his own account": str(jia.user_id),
        "his membership": str(jia.member),
        "a mail": "@example.com",
    }
    return jia, secrets


async def test_only_what_the_rows_show_is_told_and_nothing_is_logged(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """審核員的清單找不到不該說的: bodies, headers and logs, with every kind of refusal."""
    jia, secrets = await _marked(client, account_db)
    who, task_id, floor = jia.browser, jia.floor.ready.id, jia.floor
    outsider = await sign_in(client, account_db, "outsider@example.com")
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)

    typed = ("CANARY", "typed-by-him", "positive", "shown", "王小明", "已鎖定", "public")
    responses = [await ask(who, task_id, **how) for how in _questions(typed)]
    for item in [await floor.item_of(slot) for slot in floor.slots] + ["typed-by-him"]:
        responses += [await ask(who, task_id, ITEM, item=item, locale=each) for each in LOCALES]
    wrong: tuple[dict[str, Any], ...] = (
        {"state": "typed-by-him"},
        {"search": "typed-by-him"},
        {"search": "typed-by-him" * 20, "timeZone": ZONE},
        {"runType": "typed-by-him"},
    )
    responses += [await ask(who, task_id, **how) for how in wrong]
    responses += [await ask(each, task_id) for each in (outsider, Browser(client))]
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    responses += [await ask(who, task_id, operation) for operation in (UNITS, ITEM)]

    assert {each.status_code for each in responses} == {200, 401, 403, 404, 409, 422}
    told = "\n".join(said(each) for each in responses)
    assert found_in(told, secrets) == []
    for shown in ("shown answer", "王小明", '"bypassed":true', '"review":null'):
        assert shown in told
    platform = log.getvalue() + "\n".join(
        f"{r.getMessage()} {r.args}" for r in caplog.records if not r.name.startswith("httpx")
    )
    marks = {name: secret for name, secret in secrets.items() if "CANARY" in secret}
    assert found_in(platform, marks, hints=False) == []
    for word in ("typed-by-him", "shown answer", "王小明"):
        assert word not in platform, word


# --- 標記員 -------------------------------------------------------------------------------


async def test_an_annotator_gets_nothing_of_a_reviewers_list(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """標記員拿不到審核員的清單, and his own list has no way to find what others did."""
    db = account_db
    jia = await own_floor(client, db, LABEL, TEXT)
    floor, [slot] = jia.floor, jia.floor.slots
    annotator, task_id = floor.annotators[0], floor.ready.id
    await floor.write(slot, action="draft")
    outputs = _answer("negative", "somebody's answer")
    others, _ = await another(floor, slot, "李雅婷", jia.member, outputs=outputs)
    await really_review(jia.floor, others, jia.member, settled=True)
    item = await floor.item_of(slot)

    refused = [
        await ask(annotator.browser, task_id, operation, item=item, role=role)
        for operation in (UNITS, ITEM)
        for role in ("reviewer", "annotator")
    ]

    async def found(**params: str) -> dict[str, Any]:
        return ok_data(
            await annotator.browser.request(
                "GET",
                acting_path(task_id, "annotator", ITEMS),
                params={"runType": "dry_run", **params},
                headers={"Accept-Language": "en"},
            )
        )

    assert [each.status_code for each in refused] == [404] * 4
    [row] = (await found())["items"]
    assert not {"review", "state", "action", "annotator", "unitId"} & set(row)
    words = ("negative", "somebody", "李雅婷", "finalized", "locked", "disputed", "negative×1")
    for status in ({}, {"status": "saved"}):
        for word in words:
            assert (await found(search=word, timeZone=ZONE, **status))["items"] == [], word
