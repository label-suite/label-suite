"""The left column of the annotation workspace (spec annotation-workspace-access "左欄的一列只有
列出的欄位", "設定、樣本與指引都讀凍結的那一份").

What annotators did is written straight to the tables until #1317 can submit it.
"""

import io
import logging
import tracemalloc
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.dataset.service import public_values
from app.modules.task.item_summary import summarise
from app.modules.task.models import Task, TaskRunItem
from app.modules.task.service.item_texts import ItemTextReader
from tests.factories.datasets import source_file
from tests.support.annotation_list import (
    DRAFT,
    SENT,
    TASK,
    exclude_slot,
    member_of,
    ok_data,
    read_as,
    set_config,
    work_on,
)
from tests.support.annotation_workspace import (
    QUEUE,
    Workspace,
    add_workspace,
    hand_over,
)
from tests.support.bound_dataset import write_dataset
from tests.support.frozen_settings import settings_of
from tests.support.leak_scan import sent_statements
from tests.support.public_items import store_public_text
from tests.support.publications import add_ready_task, published
from tests.support.task_list import Role, sign_in
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

ROW_KEYS = {"datasetItemId", "position", "status", "summary", "turnCount", "speakerCount"}
THREAD: dict[str, str | None] = {
    "column": "talk",
    "text": "text",
    "speaker": "who",
    "turn_id": "no",
    "reply_to": None,
}


async def _summaries(mine: Workspace, **params: Any) -> list[str | None]:
    return [row["summary"] for row in (await mine.queue(**params))["items"]]


async def test_a_row_has_six_fields_and_the_place_in_ones_own_share(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 左欄一列拿得到的; the places are not those of the whole list."""
    mine = await add_workspace(client, account_db)
    task_id, items, other = mine.task.id, mine.task.items, mine.task.annotators[0]
    holders = [other, mine.member, other, mine.member, other, mine.member, mine.member]
    run = await add_trial_round(account_db, task_id, item_count=30, holders=holders)
    await exclude_slot(account_db, run.slots[6])
    await work_on(account_db, task_id, run, [SENT, SENT, SENT, DRAFT])

    response = await mine.ask(QUEUE, limit=2)
    page = ok_data(response)
    rows = [*page["items"], *(await mine.queue(offset=2, limit=2))["items"]]

    assert rows == [
        {
            "datasetItemId": str(items[index]),
            "position": position,
            "status": status,
            "summary": f"text {index + 1}",
            "turnCount": None,
            "speakerCount": None,
        }
        for position, (index, status) in enumerate(
            [(1, "submitted"), (3, "saved"), (5, "pending")], start=1
        )
    ]
    assert all(set(row) == ROW_KEYS for row in rows)
    paging = {key: value for key, value in page.items() if key != "items"}
    assert paging == {
        "total": 3,
        "limit": 2,
        "offset": 0,
        "hasMore": True,
        "totalPages": 2,
        "nextOffset": 2,
    }
    assert (await mine.frame())["itemCount"] == 3
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" in response.headers["Vary"]
    assert "ETag" not in response.headers


async def test_the_items_are_those_drawn_when_the_round_was_published(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[04-02-S70] Scenario: 樣本切分不重算, with a real publication."""
    task = await add_ready_task(audit_client, audit_db, min_annotators=2, annotators=1)
    email = "caller@example.com"
    browser = await sign_in(audit_client, audit_db, email, Role(task.id, "annotator"))
    mine = Workspace(task, browser, await member_of(audit_db, task.id, email))
    await published(task)

    page = await mine.queue(limit=100)
    card = ok_data(await read_as(browser, task.id, "annotator", TASK, runType="dry_run"))
    await audit_db.rollback()
    drawn = await audit_db.scalars(
        select(TaskRunItem.dataset_item_id).order_by(TaskRunItem.list_position)
    )

    assert [row["datasetItemId"] for row in page["items"]] == [str(item) for item in drawn]
    assert page["total"] == card["itemCount"] == (await mine.frame())["itemCount"] == 20
    assert (await mine.queue(limit=100))["items"] == page["items"]


async def test_each_annotator_has_a_queue_of_their_own(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    mine = await add_workspace(client, account_db)
    task_id, items = mine.task.id, mine.task.items
    email = "next@example.com"
    browser = await sign_in(client, account_db, email, Role(task_id, "annotator"))
    theirs = Workspace(mine.task, browser, await member_of(account_db, task_id, email))
    run = await add_trial_round(
        account_db, task_id, holders=[mine.member, mine.member, theirs.member, mine.member]
    )
    await work_on(account_db, task_id, run, [SENT, DRAFT, SENT])
    await hand_over(account_db, run.slots[1], theirs.member)

    def told(page: dict[str, Any]) -> list[tuple[str, int, str]]:
        return [(row["datasetItemId"], row["position"], row["status"]) for row in page["items"]]

    assert told(await mine.queue()) == [
        (str(items[0]), 1, "submitted"),
        (str(items[3]), 2, "pending"),
    ]
    assert told(await theirs.queue()) == [
        (str(items[1]), 1, "pending"),
        (str(items[2]), 2, "submitted"),
    ]


async def test_a_page_past_the_end_and_a_stage_not_started_are_empty(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 形狀不對與超過最後一頁 (the page)."""
    mine = await add_workspace(client, account_db)
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 10)

    past = await mine.queue(offset=50)

    assert (past["items"], past["total"], past["hasMore"]) == ([], 10, False)
    assert (await mine.queue(runType="official_run"))["total"] == 0


async def test_a_long_page_is_read_in_batches_and_keeps_its_order(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    mine = await add_workspace(client, account_db)
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 50)

    with sent_statements(app.state.engine.sync_engine) as sent:
        page = await mine.queue(limit=50)

    assert [row["summary"] for row in page["items"]] == [f"text {n}" for n in range(1, 51)]
    assert [row["position"] for row in page["items"]] == list(range(1, 51))
    assert len([each for each in sent if "public_payload" in each]) == 3


async def test_a_page_never_holds_its_items_decoded_at_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """A page of the largest items does not fit in the memory of the back end (#1279 task 4.7)."""
    records = [{"text": [1] * 20_000} for _ in range(20)]
    mine = await add_workspace(client, account_db, [source_file(records, public=["text"])])
    config = settings_of({"text": "input"})
    tracemalloc.start()
    try:
        before = tracemalloc.get_traced_memory()[0]
        values = await public_values(account_db, mine.task.items[:1], ["text"])
        one = tracemalloc.get_traced_memory()[0] - before
        del values
        tracemalloc.reset_peak()
        before = tracemalloc.get_traced_memory()[0]
        found = await ItemTextReader(account_db).queue_summaries(config, mine.task.items, "en")
        peak = tracemalloc.get_traced_memory()[1] - before
    finally:
        tracemalloc.stop()

    assert {summary.text for summary in found.values()} == {"20000 items"}
    assert len(found) == 20
    assert peak < 5 * one


LONG = "9" * 5000
SHAPES = [
    *("1", "1.10", "1e400", "-0", LONG, "true", "null", '"1.10"', '""'),
    *("[1.10, 1e400, -0]", f"[{LONG}]", "[[1], [[2.0]]]", "[]", "{}"),
    *('{"n": 1.10}', f'{{"n": {LONG}, "m": [1]}}', '[{"text": "a"}, 1]'),
    *(f'[{{"text": "hi", "who": {who}}}]' for who in ("1.10", LONG, '"A"', '{"n": 1}')),
    '[{"text": "a", "who": 1.10}, {"text": "b", "who": 1.1}, {"text": "c", "who": "1.1"}]',
    *('[{"text": 1.10, "who": "A"}]', '[{"text": "", "who": 1}]'),
]
"""Values of every shape, with numbers where a summary shows them and where it does not."""


@pytest.mark.parametrize("thread", [None, THREAD])
async def test_a_summary_is_the_same_as_with_every_number_spelled(
    client: httpx.AsyncClient, account_db: AsyncSession, thread: dict[str, str | None] | None
) -> None:
    """Most numbers are read without their spelling; no letter of a summary may tell."""
    db = account_db
    mine = await add_workspace(client, db)
    creator = (await db.get_one(Task, mine.task.id)).created_by_user_id
    items = (await write_dataset(db, creator, rows=len(SHAPES), sealed=False)).items
    for item, shape in zip(items, SHAPES, strict=True):
        await store_public_text(db, item, f'{{"talk": {shape}, "note": 2.50}}')
    config = settings_of({"talk": "input", "note": "input"}, thread=thread)

    found = await ItemTextReader(db).queue_summaries(config, items, "en")

    spelled = await public_values(db, items, ["talk", "note"])
    for item, shape in zip(items, SHAPES, strict=True):
        usual = summarise(config, spelled[item], "en", allow_id=False)
        assert found[item] == usual, shape[:80]
        assert usual.text
    assert found[items[4]].text == "9" * 1000 + "…"
    assert found[items[6]].text == "2.50"


async def test_what_is_marked_is_not_in_the_queue(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenario: 左欄裡完全沒有的: an output, a column without a role and a protected one."""
    db = account_db
    row = {
        "review": "",
        "CANARY-output": "CANARY-value",
        "CANARY-unused": "CANARY-value",
        "CANARY-gold": "CANARY-value",
    }
    file = source_file(
        [row, {**row, "review": "good"}] * 2,
        public=["review", "CANARY-output", "CANARY-unused"],
        answer=["CANARY-gold"],
        name="CANARY-FILE.json",
    )
    mine = await add_workspace(client, db, [file])
    await set_config(
        db,
        mine.task.id,
        field_role_map={"review": "input", "CANARY-output": "output"},
        list_title="CANARY-unused",
    )
    other = mine.task.annotators[0]
    run = await add_trial_round(db, mine.task.id, holders=[mine.member] * 2 + [other] * 2)
    await work_on(db, mine.task.id, run, [SENT, None, SENT])
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)

    response = await mine.ask(QUEUE)

    assert [each["summary"] for each in ok_data(response)["items"]] == [None, "good"]
    told = f"{response.headers.multi_items()} {response.text}"
    logged = log.getvalue() + "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
    assert "CANARY" not in told + logged
    assert str(mine.task.items[2]) not in told


async def test_a_summary_has_a_thousand_characters_at_most(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 摘要的長度."""
    kept = "字" * 999 + "\U0001f600"
    texts = ["字" * 1000, "字" * 1001, kept + "字"]
    file = source_file([{"review": text} for text in texts], public=["review"])
    mine = await add_workspace(client, account_db, [file])
    await set_config(account_db, mine.task.id, field_role_map={"review": "input"})
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 3)

    assert await _summaries(mine) == ["字" * 1000, "字" * 1000 + "…", kept + "…"]


async def test_a_summary_follows_the_language(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 摘要的語言."""
    file = source_file([{"review": list(range(12))}, {"review": [1]}], public=["review"])
    mine = await add_workspace(client, account_db, [file])
    await set_config(account_db, mine.task.id, field_role_map={"review": "input"})
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 2)

    chinese, english = [(await mine.queue(locale=each))["items"] for each in ("zh-TW", "en")]

    assert [row.pop("summary") for row in chinese] == ["12 筆資料", "1 筆資料"]
    assert [row.pop("summary") for row in english] == ["12 items", "1 item"]
    assert chinese == english


async def test_a_thread_tells_its_turns_and_speakers(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    turns = [
        {"no": 1, "who": "客人", "text": "想改訂位時間", "source_note": "CANARY-note"},
        {"no": 2, "who": "店員", "text": "好的"},
    ]
    file = source_file([{"talk": turns}, {"talk": turns[:1]}], public=["talk"])
    mine = await add_workspace(client, account_db, [file])
    await set_config(
        account_db, mine.task.id, field_role_map={"talk": "input"}, thread_field_map=THREAD
    )
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 2)

    rows = (await mine.queue(locale="zh-TW"))["items"]

    assert [(row["summary"], row["turnCount"], row["speakerCount"]) for row in rows] == [
        ("客人：想改訂位時間", 2, 2),
        ("客人：想改訂位時間", 1, 1),
    ]
