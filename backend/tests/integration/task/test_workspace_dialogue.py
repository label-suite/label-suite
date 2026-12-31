"""A dialogue in the annotation workspace, turn by turn (spec annotation-workspace-access "對話串只
顯示設定指到的子欄位", "很大的內容仍然全文讀得到"; annotation-dialogue "一則發言一列而且全部都在").

What becomes of every kind of value is in ``test_item_turns.py``; here it goes through the import,
the database and the real route, on both databases.
"""

import json
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_workspace import QUEUE
from tests.support.dialogue import THREAD, dialogue_field, talk_desk, turn

pytestmark = pytest.mark.integration

NOTHING = {"name": "talk", "role": "input", "format": "turns", "text": "", "turns": []}


async def test_every_turn_is_given_with_what_the_settings_point_at(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 對話串一則一列; 對話串只顯示指到的子欄位; 回覆對象留空就是根發言."""
    talk: list[Any] = [
        {"no": "u1", "who": "阿明", "text": "這台咖啡機好用嗎？", "source_note": "CANARY-甲"},
        {"no": "u2", "who": {"CANARY-name": "x"}, "text": "好用，\n但是有點吵。", "to": "u1"},
        "CANARY-bare",
        {"no": 4, "who": "﻿", "text": "", "to": "CANARY-nobody"},
    ]
    desk = await talk_desk(client, account_db, [{"talk": talk}, {"talk": talk[:1]}])

    response = await desk.mine.ask(f"{QUEUE}/{desk.items[0]}")

    assert response.json()["data"]["fields"] == [
        {
            "name": "talk",
            "role": "input",
            "format": "turns",
            "text": "",
            "turns": [
                turn("這台咖啡機好用嗎？", "阿明", "u1"),
                turn("好用，\n但是有點吵。", None, "u2", "u1"),
                turn("", None, "3"),
                turn("", None, "4"),
            ],
        }
    ]
    assert "CANARY" not in response.text + str(response.headers)
    assert "source_note" not in response.text


async def test_without_a_field_for_the_number_the_place_is_used(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有發言編號就用第幾則."""
    talk = [{"no": "CANARY", "text": "a"}, {"text": "b"}]
    desk = await talk_desk(
        client, account_db, [{"talk": talk}] * 2, thread={**THREAD, "turn_id": None}
    )

    assert (await dialogue_field(desk))["turns"] == [turn("a"), turn("b", number="2")]


async def test_a_column_that_is_no_list_of_turns_is_a_text(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 對話串的欄位整欄就是文字; the left column says the same."""
    content = (
        '[{"talk": "想改訂位時間"}, {"talk": 1.10}, {"talk": true}, {"talk": null},'
        ' {"talk": {"text": "CANARY"}}, {"talk": []}]'
    )
    desk = await talk_desk(client, account_db, content.encode(), public=["talk"])

    fields = [await dialogue_field(desk, number) for number in range(6)]
    rows = (await desk.mine.queue())["items"]

    texts = ["想改訂位時間", "1.10", "true", "", "", ""]
    assert [(each["format"], each["text"], each["turns"]) for each in fields] == [
        ("text", text, None) for text in texts
    ]
    assert [(row["summary"], row["turnCount"]) for row in rows] == [
        (text or None, None) for text in texts
    ]


async def test_a_dialogue_without_any_text_has_no_turn(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 整串沒有文字只寫一次沒有內容; 清單裡都是文字, as far as it is given.

    The left column still counts what is there, and says nothing for a list without an object.
    """
    count = 524_000
    long = "[" + ",".join(["1"] * count) + "]"
    four = '[{"who": "A"}, {"text": ""}, 3, null]'
    texts = '["CANARY-甲", "CANARY-乙"]'
    content = f'[{{"talk": {four}}}, {{"talk": {texts}}}, {{"talk": {long}}}]'
    desk = await talk_desk(client, account_db, content.encode(), public=["talk"])

    told = [await desk.mine.ask(f"{QUEUE}/{item}") for item in desk.items]
    rows = (await desk.mine.queue())["items"]

    assert [each.json()["data"]["fields"] for each in told] == [[NOTHING]] * 3
    assert all(len(each.content) < 2048 for each in told)
    assert "CANARY" not in "".join(each.text for each in told)
    assert [(row["summary"], row["turnCount"]) for row in rows] == [
        ("4 items", None),
        (None, None),
        (None, None),
    ]


async def test_one_turn_with_a_text_brings_all_of_them(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只有一則有文字就照常列出; three blanks are a text."""
    talks = [[{"who": "A"}, {"text": text}, 3, None] for text in ("有", "   ")]
    desk = await talk_desk(client, account_db, [{"talk": talk} for talk in talks])

    for number, text in enumerate(("有", "   ")):
        assert (await dialogue_field(desk, number))["turns"] == [
            turn("", "A", "1"),
            turn(text, None, "2"),
            turn("", None, "3"),
            turn("", None, "4"),
        ]


async def test_twenty_thousand_turns_are_all_there(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 兩萬則的對話串全部給."""
    talk: list[dict[str, Any]] = [
        {"no": n, "who": f"P{n % 7}", "text": f"t{n:05}"} for n in range(20_000)
    ]
    compact = (",", ":")
    talk[-1]["text"] += "x" * (1024 * 1024 - len(json.dumps({"talk": talk}, separators=compact)))
    content = json.dumps([{"talk": talk}, {"talk": talk[:1]}], separators=compact).encode()
    desk = await talk_desk(client, account_db, content, public=["talk"])

    response = await desk.mine.ask(f"{QUEUE}/{desk.items[0]}")

    data = response.json()["data"]
    assert set(data) == {
        *("datasetItemId", "fields", "prefills", "answer"),
        *("cycleNo", "roundNo"),
    }
    turns = data["fields"][0]["turns"]
    assert [each["text"] for each in turns] == [each["text"] for each in talk]
    assert len(response.content) <= 5 * 1024 * 1024


@pytest.mark.parametrize(
    ("value", "kind"),
    [([{"text": "a"}], "raw_turns"), ([["甲"], ["乙"]], "json"), (["甲", "乙"], "json")],
)
async def test_without_dialogue_fields_the_whole_value_is_json(
    client: httpx.AsyncClient, account_db: AsyncSession, value: list[Any], kind: str
) -> None:
    """Scenarios: 沒設定對話串欄位的後備; 沒有物件的清單可以在原文上圈選, as far as it is given."""
    desk = await talk_desk(client, account_db, [{"talk": value}] * 2, thread=None)

    assert await dialogue_field(desk) == {
        "name": "talk",
        "role": "input",
        "format": kind,
        "text": json.dumps(value, indent=2, ensure_ascii=False),
        "turns": None,
    }


async def test_a_side_of_a_pair_is_never_given_turn_by_turn(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 配對的一邊是物件陣列, as far as it is given."""
    record = {"a": "one", "b": [{"text": "two"}]}
    desk = await talk_desk(
        client,
        account_db,
        [record] * 2,
        thread=None,
        roles={"a": "input", "b": "input"},
        input_type="item_pair",
        item_names=["", ""],
    )

    fields = (await desk.mine.question(desk.items[0]))["fields"]

    assert [(each["format"], each["turns"]) for each in fields] == [
        ("text", None),
        ("raw_turns", None),
    ]
