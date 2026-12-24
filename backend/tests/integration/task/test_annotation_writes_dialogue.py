"""Saving and submitting marks in a dialogue (spec annotation-submission "送出前每一種都要完成而且
一次說完"; annotation-dialogue "沒有設定對話串欄位時只能讀", "沒有標示的要說有幾個").

Which place is right is in ``answer_check_cases.json``; here answers go through the real routes, are
stored and read back, on both databases.
"""

import json
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_list import ok_data
from tests.support.annotation_writes import ACTIONS, Action, output, stored
from tests.support.dialogue import mark, talk_desk
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

each_action = pytest.mark.parametrize("action", ACTIONS)

ENTITIES, RELATIONS = "entity_recognition", "relation_identification"
TALK: list[dict[str, Any]] = [
    {"no": 7, "who": "CANARY-A", "text": "Ann met Bob."},
    {"no": 7, "who": "CANARY-B", "text": "They met 😀 in Rome."},
    {"no": 9, "text": 42},
]
RECORDS: list[dict[str, Any]] = [{"talk": TALK}, {"talk": TALK[:1]}]


def _entity(text: str, start: int, utterance: int | None = 1) -> dict[str, Any]:
    return {"label": "target", **mark(text, start, utterance)}


def _entities(*spans: dict[str, Any]) -> dict[str, Any]:
    return output(ENTITIES, {"spans": list(spans)})


@each_action
async def test_marks_are_stored_with_their_turn_and_read_back(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    """Scenario: 對話串收得下的作答; two turns have the same number, and the place still counts."""
    desk = await talk_desk(client, account_db, RECORDS, ENTITIES, RELATIONS)
    entities = _entities(
        _entity("Ann", 0),
        _entity("Bob.", 8),
        _entity("The", 0, 2),
        _entity("Rome", 14, 2),
        _entity("42", 0, 3),
        {"label": "aspect", "text": "Rome", "utterance": 2},
        {"label": "aspect", "text": "Oslo"},
    )
    parts = {
        "subject": mark("Ann", 0),
        "relation": mark("met", 5, 2),
        "object": mark("42", 0, 3),
    }
    relations = output(RELATIONS, {"triples": [parts]})

    await desk.wrote(action, entities, relations)

    assert (await desk.mine.question(desk.items[0]))["answer"]["outputs"] == [entities, relations]
    [record] = await desk.records()
    assert [each["value"] for each in record.answer_payload["outputs"]] == [
        entities["value"],
        relations["value"],
    ]


@each_action
async def test_a_wrong_place_is_refused_and_nothing_is_written(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    """Scenario: 對照對話串的每一則, through the real route."""
    desk = await talk_desk(client, account_db, RECORDS, ENTITIES)
    before = await stored(account_db)
    wrong = _entities(
        _entity("CANARY", 0, None),
        _entity("CANARY", 0, 4),
        _entity("CANARY-long", 8),
        _entity("CANARY", 0, 2),
        _entity("Ann met", 0),
        _entity("met Bob", 4),
    )

    response = await desk.send(action, wrong)

    body = assert_status(response, 400, "ANNOTATION_INVALID")
    at = "outputs.0.value.spans"
    assert sorted((each["field"], each["code"]) for each in body["errors"]) == [
        (f"{at}.0", "segment_missing"),
        (f"{at}.1", "segment_missing"),
        (f"{at}.2", "out_of_text"),
        (f"{at}.3", "text_mismatch"),
        (f"{at}.5", "overlap"),
    ]
    assert "CANARY" not in response.text
    assert await stored(account_db) == before


@each_action
async def test_entities_without_a_place_are_stored_as_they_are(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    """Scenarios: 定位不到的實體照樣存; 定位不到的實體照樣送出, the platform's half."""
    talk = [{"text": "台北 高雄"}, {"text": "台北 高雄 台北"}, {"text": "高雄"}]
    desk = await talk_desk(client, account_db, [{"talk": talk}] * 2, ENTITIES)
    places = _entities(
        {"label": "target", "text": "台北", "utterance": 2}, {"label": "target", "text": "高雄"}
    )

    await desk.wrote(action, places)

    assert (await desk.mine.question(desk.items[0]))["answer"]["outputs"] == [places]


async def test_drafts_from_before_go_on_where_they_were(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 對話串可以圈選之前存的草稿: nothing marked yet, or unable to determine."""
    for number, begun in enumerate(
        (output(ENTITIES), output(ENTITIES, bypassed=True, reason="Not possible yet"))
    ):
        desk = await talk_desk(
            client, account_db, RECORDS, ENTITIES, email=f"a{number}@example.com"
        )
        await desk.wrote("draft", begun)

        assert (await desk.mine.question(desk.items[0]))["answer"]["outputs"] == [begun]
        done = await desk.wrote("submission", _entities(_entity("Ann", 0)))
        assert done["status"] == "submitted"


@each_action
async def test_an_item_that_is_one_text_is_marked_like_any_text(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    """Scenario: 那一筆是一段文字."""
    records: list[dict[str, Any]] = [{"talk": "Ann met Bob."}, *RECORDS[1:]]
    desk = await talk_desk(client, account_db, records, ENTITIES)

    refused = await desk.send(action, _entities(_entity("Ann", 0)))
    taken = await desk.send(action, _entities(_entity("Ann", 0, None)))

    assert_status(refused, 400, "ANNOTATION_INVALID")
    assert ok_data(taken)["revision"]


@each_action
async def test_without_dialogue_fields_only_unable_to_determine_is_taken(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    """Scenarios: 繞過畫面在原始內容上標記; 沒設定對話串欄位時用無法判定送出."""
    desk = await talk_desk(client, account_db, RECORDS, "sequence_tagging", thread=None)
    before = await stored(account_db)
    shown = (await desk.mine.question(desk.items[0]))["fields"][0]["text"]
    words = "CANARY-A"
    marked = {"label": "PER", **mark(words, shown.index(words), None)}

    response = await desk.send(action, output("sequence_tagging", {"spans": [marked]}))

    body = assert_status(response, 400, "ANNOTATION_INVALID")
    assert [(each["field"], each["code"]) for each in body["errors"]] == [
        ("outputs.0", "not_markable")
    ]
    assert "CANARY" not in json.dumps(body)
    assert await stored(account_db) == before
    unable = output("sequence_tagging", bypassed=True, reason="The fields are not set")
    assert (await desk.wrote(action, unable))["revision"]


@each_action
async def test_a_dialogue_without_any_text_takes_no_mark(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    """Scenario: 整串沒有文字只寫一次沒有內容: unable to determine is the way out."""
    records: list[dict[str, Any]] = [{"talk": [{"who": "A"}, 3]}, *RECORDS[1:]]
    desk = await talk_desk(client, account_db, records, ENTITIES)

    body = assert_status(
        await desk.send(action, _entities(_entity("Ann", 0))), 400, "ANNOTATION_INVALID"
    )

    assert [each["code"] for each in body["errors"]] == ["segment_missing"]
    unable = output(ENTITIES, bypassed=True, reason="There is no text")
    assert (await desk.wrote(action, unable))["revision"]
