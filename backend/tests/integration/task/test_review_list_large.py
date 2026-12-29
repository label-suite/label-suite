"""Answers too large for a page of a reviewer's list (reviewer-list-rows D6).

Covers "很大的答案不擋住清單，也不寫錯的統計" of the spec review-unit-list, the platform's half, and
"關係全都不同時記憶體不變大". The answers are made up and hold no ground-truth answer (Hard Rule 6).
"""

import asyncio
import json
import os
import subprocess
import sys
import uuid
from pathlib import Path
from typing import Any

import httpx
import pytest
from anyio import CapacityLimiter
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.annotation_list import ok_data
from tests.support.leak_scan import sent_statements
from tests.support.query_plans import asked_of, text_sent
from tests.support.review_list import ITEM, another, ask, listed, own_floor, stored, triples
from tests.support.review_reader_memory import large_answer
from tests.support.review_workspace import Reviewer

pytestmark = pytest.mark.integration

LABEL, TEXT, LINKS = "single_label", "free_text", "relation_identification"
MIB = 1 << 20


def _answer(label: str, size: int) -> list[dict[str, Any]]:
    return [stored(LABEL, {"paths": [[label]]}), stored(TEXT, {"text": "x" * size})]


async def _item(who: Reviewer, item: object, **how: Any) -> httpx.Response:
    how = {"runType": who.floor.kind} | how
    return await ask(who.browser, who.floor.ready.id, ITEM, item=item, **how)


async def _large_scene(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Reviewer, list[Any]]:
    """Return a reviewer of three items: the second has 12 MiB of answers, one not his."""
    jia = await own_floor(client, db, LABEL, TEXT, slots=3)
    floor, (first, large, last) = jia.floor, jia.floor.slots
    await another(floor, first, "甲", jia.member, outputs=_answer("positive", 10))
    for name, reviewer in (("乙", jia.member), ("丙", floor.reviewers[1]), ("丁", jia.member)):
        await another(floor, large, name, reviewer, outputs=_answer("negative", 4 * MIB))
    await another(floor, last, "戊", jia.member, outputs=_answer("neutral", 10))
    return jia, [await floor.item_of(slot) for slot in (first, large, last)]


async def test_what_does_not_fit_is_marked_and_has_no_part_of_its_statistics(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S238] 答案很大的那幾筆先顯示載入中, the platform's half."""
    jia, (first, large, last) = await _large_scene(client, account_db)

    rows = (await listed(jia))["items"]

    assert [row["datasetItemId"] for row in rows] == [str(e) for e in (first, large, large, last)]
    contents = [row["review"] for row in rows]
    # What came along with the statement before the page was full is told all the same.
    assert [content["answersDeferred"] for content in contents] == [False, True, True, False]
    for row in rows[1:3]:
        assert (row["review"]["results"], row["review"]["statistics"]) == (None, None)
        assert row["annotator"]["name"] in {"乙", "丁"}
        assert (row["state"], row["action"]) == ("pending", "edit")
    assert contents[0]["results"][0]["lines"] == [["positive"]]


async def test_an_item_asked_for_on_its_own_is_what_the_list_would_have_said(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """放不下的樣本隨後補上: with the answers of his own units, and the statistics of all."""
    jia, (_, large, last) = await _large_scene(client, account_db)
    rows = (await listed(jia, offset=3))["items"]
    mine = [row["unitId"] for row in (await listed(jia))["items"][1:3]]

    of_large, of_last = [ok_data(await _item(jia, item)) for item in (large, last)]

    assert of_large["datasetItemId"] == str(large)
    assert [each["unitId"] for each in of_large["units"]] == mine
    results = of_large["units"][0]["results"]
    assert [each["lines"] for each in results] == [[["negative"]], [["x" * 40 + "…"]]]
    assert of_large["statistics"][0]["counts"] == [{"name": "negative", "count": 3}]
    # The same answers through the list, when they fit.
    [row] = rows
    assert row["review"]["answersDeferred"] is False
    assert of_last["statistics"] == row["review"]["statistics"]
    assert of_last["units"] == [{"unitId": row["unitId"], "results": row["review"]["results"]}]


async def test_an_ordinary_page_needs_one_request(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """一般的任務只有一個請求: 100 rows of three answers of 20 KiB each."""
    jia = await own_floor(client, account_db, LABEL, TEXT, slots=34)
    for slot in jia.floor.slots:
        for number in range(3):
            answer = _answer("positive", 20 * 1024)
            await another(jia.floor, slot, f"p{number}", jia.member, outputs=answer)

    page = await listed(jia, limit=100)

    assert len(page["items"]) == 100
    assert {row["review"]["answersDeferred"] for row in page["items"]} == {False}


async def test_relations_are_named_whichever_answer_they_first_came_in(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The names are read again by their place; the first ten and their numbers are right."""
    jia = await own_floor(client, account_db, LINKS)
    [slot] = jia.floor.slots
    for number in range(3):
        # Of 40 kinds in each answer 20 are in the next as well.
        names = [f"r{kind:03}" for kind in range(number * 20, number * 20 + 40)]
        value = triples(*(("a", name, "b") for name in names))
        await another(jia.floor, slot, f"p{number}", jia.member, outputs=[stored(LINKS, value)])

    of_item = ok_data(await _item(jia, await jia.floor.item_of(slot)))

    [statistics] = of_item["statistics"]
    # All kinds with two are equal, so those that came first are listed.
    assert statistics["counts"] == [{"name": f"r{kind:03}", "count": 2} for kind in range(20, 30)]
    assert statistics["hasMore"] is True


async def test_only_one_item_is_read_at_a_time_and_whoever_waits_holds_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    jia = await own_floor(client, account_db, LABEL)
    [slot] = jia.floor.slots
    await another(jia.floor, slot, "甲", jia.member, outputs=_answer("positive", 1))
    item, places = await jia.floor.item_of(slot), app.state.review_item_limiter
    assert isinstance(places, CapacityLimiter)
    assert places.total_tokens == 1

    async with places:
        waiting = asyncio.create_task(_item(jia, item))
        while not places.statistics().tasks_waiting:
            assert not waiting.done()
            await asyncio.sleep(0.01)
        held = app.state.engine.sync_engine.pool.checkedout()
        # Nobody else waits for it.
        assert (await listed(jia))["total"] == 1

    assert held == 0
    assert (await waiting).status_code == 200


async def test_a_page_asks_for_no_answer_once_it_is_full(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The short answers come together, a long one alone and only while there is room.

    What is counted is what the database sends, not what the list then says (Codex on #1506).
    """
    jia = await own_floor(client, account_db, TEXT, slots=2)
    short, long = jia.floor.slots
    await another(jia.floor, short, "short", jia.member, outputs=_answer("positive", 10)[1:])
    for number in range(6):
        outputs = _answer("positive", 5 * MIB)[1:]
        await another(jia.floor, long, f"p{number}", jia.member, outputs=outputs)
        account_db.expunge_all()

    with sent_statements(app.state.engine.sync_engine) as sent:
        rows = (await listed(jia))["items"]

    assert [row["review"]["answersDeferred"] for row in rows] == [False] + [True] * 6
    reads = [each for each in sent if "answer_payload" in each]
    # One for the short ones, which tells that the others are long, and the two that fill 8 MiB.
    assert ["CASE" in each for each in reads] == [True, False, False]


async def test_what_the_database_sends_stays_within_the_limit_and_one_answer(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Long and short answers in turn, not all of them ASCII; the bytes are counted, not the rows.

    The short ones behind a long one come with the statement before it, so they have to count
    before it is read, although they are told after it.
    """
    jia = await own_floor(client, account_db, TEXT, slots=2)
    short = "字" * 5_000 + "x" * 30_000
    nearly_full = [int(4.9 * MIB), int(3 * MIB), *[0] * 14]
    for slot, sizes in zip(jia.floor.slots, (nearly_full, [5 * MIB, *[0] * 15]), strict=True):
        for number, size in enumerate(sizes):
            text = "x" * size or (short if slot == jia.floor.slots[1] else "short")
            outputs = [stored(TEXT, {"text": text})]
            await another(jia.floor, slot, f"p{number}", jia.member, outputs=outputs)
        account_db.expunge_all()
    engine: AsyncEngine = app.state.engine

    with asked_of(engine.sync_engine) as asked:
        rows = (await listed(jia, limit=100))["items"]

    reads = [each for each in asked if "answer_payload" in each[0]]
    sent = await text_sent(engine, reads)
    assert 8 * MIB <= sent <= 13 * MIB + 1024
    # The first item was read to its end and the second was not.
    assert [row["review"]["answersDeferred"] for row in rows] == [False] * 16 + [True] * 16


async def test_the_names_of_a_page_need_no_second_read(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """What is read once more would not be counted; the item on its own reads it again."""
    jia = await own_floor(client, account_db, LINKS)
    [slot] = jia.floor.slots
    value = triples(("a", "met", "b"), ("a", "saw", "b"))
    for number in range(5):
        await another(jia.floor, slot, f"p{number}", jia.member, outputs=[stored(LINKS, value)])
    engine = app.state.engine.sync_engine

    with sent_statements(engine) as for_the_page:
        [row, *_] = (await listed(jia))["items"]
    with sent_statements(engine) as for_the_item:
        of_item = ok_data(await _item(jia, row["datasetItemId"]))

    [statistics] = of_item["statistics"]
    assert statistics["counts"] == [{"name": "met", "count": 5}, {"name": "saw", "count": 5}]
    assert row["review"]["statistics"] == [statistics]
    reads = [
        sum("answer_payload" in each for each in some) for some in (for_the_page, for_the_item)
    ]
    assert reads == [1, 2]


# --- 記憶體 -------------------------------------------------------------------------------

BACKEND = Path(__file__).resolve().parents[3]
MORE = 20_000_000 if sys.platform == "linux" else 60_000_000
"""How much more memory ten times as many answers may take. The 20 MB of the spec are for Linux,
where the platform runs; macOS gives freed memory back later. One batch of a cursor would already
be 250 MB."""


def _read_apart(engine: AsyncEngine, how: str, *ids: uuid.UUID) -> tuple[int, bool, list[Any]]:
    """Read an item in a process of its own; return its peak, whether it read all, and counts."""
    where = {key: value for key, value in os.environ.items() if key != "DATABASE_URL"}
    if engine.dialect.name == "sqlite":
        where["SQLITE_PATH"] = str(engine.url.database)
    else:
        where["DATABASE_URL"] = engine.url.render_as_string(hide_password=False)
    ran = subprocess.run(  # noqa: S603 - this interpreter and a module of the tests
        [sys.executable, "-m", "tests.support.review_reader_memory", how, *map(str, ids)],
        cwd=BACKEND,
        env=where,
        capture_output=True,
        text=True,
        check=False,
        timeout=120,
    )
    assert ran.returncode == 0, ran.stderr[-800:]
    peak, is_whole, counts = json.loads(ran.stdout)
    return peak, is_whole, counts


@pytest.mark.skipif(sys.platform == "win32", reason="Windows does not tell the peak this way")
async def test_ten_times_as_many_relations_do_not_take_more_memory(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """關係全都不同時記憶體不變大: 20 answers of 5 MiB and 2 of them, within 20 MB.

    The whole reading is measured, from what the database sends to the names that are read again.
    """
    jia = await own_floor(client, account_db, LINKS, slots=2)
    few, many = jia.floor.slots
    for slot, answers in ((few, 2), (many, 20)):
        for number in range(answers):
            outputs = [stored(LINKS, large_answer(number))]
            await another(jia.floor, slot, f"p{number}", jia.member, outputs=outputs)
            account_db.expunge_all()
    run_id = jia.floor.work.run_id
    of_few, of_many = [await jia.floor.item_of(slot) for slot in (few, many)]
    engine = app.state.engine

    small, _, first = _read_apart(engine, "item", run_id, of_few)
    large, is_whole, counts = _read_apart(engine, "item", run_id, of_many)
    page, is_all, _ = _read_apart(engine, "page", run_id, of_many)

    assert is_whole
    assert counts == first == [[f"{number:x}", 1] for number in range(10)]
    assert large - small < MORE
    # A page stops after the second answer, so it takes no more than those two do.
    assert not is_all
    assert page - small < MORE


async def test_an_item_that_does_not_exist_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    jia = await own_floor(client, account_db, LABEL)

    assert (await _item(jia, uuid.uuid4())).status_code == 404
