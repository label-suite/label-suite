"""What each row of an annotator's list is summed up by (spec annotation-list 「文本摘要取自一個
欄位」「產不出文字時摘要和 ID 欄相同」; spec 04-01 §文本摘要怎麼來).

Every shape of a value is in ``tests/unit/task/test_item_summary.py``. Here the datasets go
through the real import and the lists through a real publication, so what is asked for and sent is
what somebody gets.
"""

import logging
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.datasets import source_file
from tests.support.leak_scan import sent_statements
from tests.support.listed_task import SPARE, Listed, add_listed_task, file_of

pytestmark = pytest.mark.integration

TEXT = {"text": "input"}
TALK = {"talk": "input"}
THREAD: dict[str, str | None] = {
    "column": "talk",
    "text": "say",
    "speaker": "who",
    "turn_id": None,
    "reply_to": None,
}
SILENT = {**THREAD, "speaker": None}


async def _summaries(mine: Listed, locale: str = "zh-TW") -> list[str]:
    return [row["summary"] for row in await mine.rows(locale=locale)]


async def test_one_column_sums_an_item_up(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S75] Scenario: 摘要是單一欄位."""
    records = [{"title": "第二個", "text": "第一個"}, {"title": "only", "text": " "}]
    mine = await add_listed_task(client, account_db, records, {"text": "input", "title": "input"})

    assert await _summaries(mine) == ["第一個", "only"]


async def test_an_output_as_the_title_counts_as_none_and_is_not_asked_for(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """[04-01-S76] Scenario: 指定輸出欄位當清單標題視同沒指定."""
    records = [{"text": "words", "gold": "CANARY-gold"}]
    roles = {"text": "input", "gold": "output"}
    mine = await add_listed_task(client, account_db, records, roles, list_title="gold")

    with caplog.at_level(logging.DEBUG):
        response = await mine.ask()

    assert response.json()["data"]["items"][0]["summary"] == "words"
    assert "CANARY" not in response.text + caplog.text


async def test_an_empty_title_gives_way_to_the_first_input_with_a_text(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S77] Scenario: 指定欄位是空的就補位."""
    records = [
        {"source": "Diary", "a": "A", "b": "B"},
        {"source": "", "a": None, "b": "B"},
    ]
    roles = {"a": "input", "b": "input", "source": "evidence"}
    mine = await add_listed_task(client, account_db, records, roles, list_title="source")

    assert await _summaries(mine) == ["Diary", "B"]


async def test_without_any_text_the_summary_is_the_id(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S78] Scenario: 都產不出文字就退回 id: both cells are cut the same way."""
    long = "x" * 250
    records = [{"id": "absa-001", "text": ""}, {"id": long, "text": None}]
    mine = await add_listed_task(client, account_db, records, TEXT, public=["id", "text"])

    found = [(row["sampleId"], row["summary"]) for row in await mine.rows()]
    assert found == [("absa-001",) * 2, ("x" * 200 + "…",) * 2]


@pytest.mark.parametrize("without_id", [41, 3])
async def test_without_an_id_too_it_is_the_position(
    client: httpx.AsyncClient, account_db: AsyncSession, without_id: int
) -> None:
    """[04-01-S79] Scenario: 連 id 都沒有就顯示列號: the 42nd record, the seventh of the round."""
    records: list[dict[str, Any]] = [
        {"id": f"CANARY-{n}", "text": "" if n == 41 else f"text {n}"} for n in range(60)
    ]
    del records[without_id]["id"]
    mine = await add_listed_task(
        client,
        account_db,
        records,
        TEXT,
        public=["id", "text"],
        drawn=10,
        wanted=lambda places: places[6] == 41 and 3 not in places,
    )

    page = await mine.page()
    assert [row["sampleId"] for row in page["items"]] == [str(n) for n in range(1, 11)]
    assert page["items"][6]["summary"] == "7"
    assert "CANARY" not in repr(page)


async def test_a_protected_id_is_in_neither_cell(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """[04-01-S194] Scenario: 受保護的 id 不出現在摘要, also when the title is the id."""
    records = [{"id": f"CANARY-{n}", "text": "" if n == 0 else f"text {n}"} for n in range(4)]
    mine = await add_listed_task(
        client,
        account_db,
        records,
        TEXT,
        files=[
            source_file(records, public=["text"], other=["id"]),
            source_file(records[:SPARE], public=["text"], other=["id"]),
        ],
        wanted=lambda places: places[2] == 0 and set(places) == set(range(4)),
        list_title="id",
    )

    with caplog.at_level(logging.DEBUG):
        page = await mine.page()

    [row] = [each for each in page["items"] if each["sampleId"] == "3"]
    assert row["summary"] == "3"
    others = {each["summary"] for each in page["items"]} - {"3"}
    assert others == {"text 1", "text 2", "text 3"}
    assert "CANARY" not in repr(page) + caplog.text


async def test_an_id_only_some_records_have_is_no_summary_either(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The list shows positions, so a title that is the ``id`` cannot be used for any row."""
    records = [{"id": "CANARY-1", "text": "one"}, {"text": "two"}]
    files = [file_of(records, ["id", "text"]), file_of(records[:1] * SPARE, ["id", "text"])]
    mine = await add_listed_task(client, account_db, records, TEXT, files=files, list_title="id")

    assert await _summaries(mine) == ["one", "two"]


@pytest.mark.parametrize(
    ("value", "chinese", "english"),
    [
        pytest.param([{"n": n} for n in range(5)], "5 筆資料", "5 items", id="list"),
        pytest.param({"a": 1, "b": 2, "c": 3}, "3 個欄位", "3 fields", id="object"),
    ],
)
async def test_a_nested_value_is_counted_in_the_language_of_the_request(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    value: object,
    chinese: str,
    english: str,
) -> None:
    """[04-01-S80][04-01-S81] Scenarios: 物件陣列顯示筆數; 純物件顯示欄位數."""
    mine = await add_listed_task(client, account_db, [{"text": value}], TEXT)

    assert await _summaries(mine) == [chinese]
    assert await _summaries(mine, "en") == [english]
    assert "Accept-Language" in (await mine.ask()).headers["Vary"]


async def test_a_thread_is_its_first_text(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S82][04-01-S84] Scenarios: 對話串取第一則文字; 沒設發言者就不加前綴."""
    talk = [{"speaker": "CANARY", "say": "你好"}, {"speaker": "CANARY", "say": "嗨"}]
    mine = await add_listed_task(client, account_db, [{"talk": talk}], TALK, thread=SILENT)

    assert await _summaries(mine) == ["你好"]


async def test_a_speaker_stands_before_the_text(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S83][04-01-S86] Scenarios: 有發言者就加前綴; 摘要標籤只在工作區顯示."""
    talk = [{"who": "王小明", "say": "你好"}, {"who": "店員", "say": "歡迎"}]
    mine = await add_listed_task(client, account_db, [{"talk": talk}], TALK, thread=THREAD)

    [row] = await mine.rows()
    assert row["summary"] == "王小明：你好"
    assert not {"turnCount", "speakerCount"} & set(row)
    assert await _summaries(mine, "en") == ["王小明: 你好"]


async def test_no_column_is_picked_for_its_name(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S85] Scenario: 沒設對話串欄位不硬取 text."""
    records = [{"talk": [{"text": "CANARY-a"}, {"text": "CANARY-b"}]}]
    mine = await add_listed_task(client, account_db, records, TALK)

    page = await mine.page()
    assert page["items"][0]["summary"] == "2 筆資料"
    assert "CANARY" not in repr(page)


async def test_nobody_is_guessed_from_an_at_sign(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S114] Scenario: 前綴與標籤不靠猜."""
    records = [{"talk": [{"say": "@王小明 你好"}]}]
    mine = await add_listed_task(client, account_db, records, TALK, thread=SILENT)

    assert await _summaries(mine) == ["@王小明 你好"]


async def test_a_thousand_characters_are_sent_and_the_rest_is_cut(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    whole = "字" * 999 + "\U0001f600"
    mine = await add_listed_task(
        client, account_db, [{"text": whole}, {"text": whole + "尾"}], TEXT
    )

    assert await _summaries(mine) == [whole, whole + "…"]


async def test_the_content_of_a_page_is_read_once(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The ID and the summary come from one read: a page of the largest records takes seconds."""
    records = [{"id": n + 0.50, "text": f"text {n}"} for n in range(12)]
    mine = await add_listed_task(client, account_db, records, TEXT, public=["id", "text"])

    with sent_statements(app.state.engine.sync_engine) as sent:
        rows = await mine.rows()

    assert [row["sampleId"] for row in rows] == [f"{n}.5" for n in range(12)]
    assert sum("dataset_item.public_payload" in statement for statement in sent) == 1
