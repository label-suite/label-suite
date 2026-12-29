"""What the answers to a dialogue start with (spec annotation-prefill "對話串的預填知道屬於哪一則",
"沒有起訖的實體只定位到唯一的一處", "宣告的預填欄位從嚴守門").

Whether a mark can be shown is judged on the page. Here is what it is told: which turn, by its
place, and nothing about a number that could not be found.
"""

import io
import logging
from collections.abc import Callable, Mapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.dataset.models import DatasetImportBatch
from app.modules.task.models import Task
from tests.support.annotation_prefills import (
    ENTITIES,
    LABEL,
    RELATIONS,
    TAGGING,
    bind_draft,
    part,
    records_file,
    told_by,
)
from tests.support.annotation_workspace import FRAME, QUEUE
from tests.support.annotation_writes import Desk
from tests.support.bound_dataset import write_dataset
from tests.support.dialogue import THREAD, talk_desk

pytestmark = pytest.mark.integration

ROLES = {"talk": "input", "ref": "evidence"}
DECLARED = {ENTITIES: "ref"}
NOWHERE = {"segment": None, "start": None, "end": None}
TALK = [
    {"no": "a1", "text": "早"},
    {"no": "a2", "text": "今天天氣很好"},
    {"no": "a3", "text": "嗯"},
]


def _span(utterance: object = None, **more: Any) -> dict[str, Any]:
    written = {} if utterance is None else {"utterance": utterance}
    return {"start": 2, "end": 4, "label": "PER", **written, **more}


def _told(utterance: int | None = None, **more: Any) -> dict[str, Any]:
    place = {"segment": None, "start": 2, "end": 4}
    return {**place, "label": "PER", "text": None, "utterance": utterance, **more}


async def _tagged(
    client: httpx.AsyncClient,
    db: AsyncSession,
    talk: object,
    spans: list[dict[str, Any]],
    **more: Any,
) -> Desk:
    """Return an annotator of a tagging task whose output column holds these spans."""
    record = {"talk": talk, "tags": spans}
    roles = {"talk": "input", "tags": "output"}
    return await talk_desk(client, db, [record] * 2, TAGGING, roles=roles, **more)


NUMBERS = [{**turn, "no": number} for number, turn in enumerate(TALK, start=1)]
TWICE = [{**turn, "no": "a2" if turn["no"] == "a1" else turn["no"]} for turn in TALK]


@pytest.mark.parametrize(
    ("talk", "written", "thread", "place"),
    [
        pytest.param(TALK, "a2", THREAD, 2, id="by its number"),
        pytest.param(TALK, "2", {**THREAD, "turn_id": None}, 2, id="by its place"),
        pytest.param(NUMBERS, "2", THREAD, 2, id="a number and a text"),
        pytest.param(NUMBERS, 2, THREAD, 2, id="a text and a number"),
        pytest.param(TWICE, "a2", THREAD, None, id="a number twice"),
        pytest.param(TALK, "CANARY-a9", THREAD, None, id="a number nobody has"),
        pytest.param(TALK, "CANARY" * 9_000, THREAD, None, id="a very long one"),
        pytest.param(TALK, ["CANARY"], THREAD, None, id="no text"),
        pytest.param(TALK, " ", THREAD, None, id="a blank"),
        pytest.param(TALK, None, THREAD, None, id="nothing"),
    ],
)
async def test_the_number_of_a_turn_becomes_its_place(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
    talk: list[dict[str, Any]],
    written: object,
    thread: Mapping[str, str | None],
    place: int | None,
) -> None:
    """Scenario: 預標記以發言編號寫屬於哪一則, the platform's half; not why there is none."""
    desk = await _tagged(client, account_db, talk, [_span(written)], thread=thread)
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)

    response = await desk.mine.ask(f"{QUEUE}/{desk.items[0]}")

    [prefill] = response.json()["data"]["prefills"]
    assert prefill == {
        "outputType": TAGGING,
        "value": {"shape": "spans", "value": [_told(place)]},
    }
    logged = log.getvalue() + "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
    assert "CANARY" not in response.text + logged


async def test_a_number_is_compared_as_the_file_writes_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """``1e300`` stays in its spelling, and ``1.0`` is not called ``1``."""
    span = '{"start": 2, "end": 4, "label": "PER", "utterance": %s}'
    spans = ", ".join(span % written for written in ("1e300", '"1e300"', "1.0", "1", "true"))
    talk = '[{"no": 1e300, "text": "x"}, {"no": 1.0, "text": "y"}, {"no": true, "text": "z"}]'
    record = f'{{"talk": {talk}, "tags": [{spans}]}}'
    desk = await talk_desk(
        client,
        account_db,
        f"[{record}, {record}]".encode(),
        TAGGING,
        roles={"talk": "input", "tags": "output"},
        public=["talk", "tags"],
    )

    [told, _] = await told_by(desk.mine)

    assert [each["utterance"] for each in told[TAGGING]["value"]] == [1, 1, 2, None, 3]


@pytest.mark.parametrize("value", ["今天天氣很好", [["今天"]], [{"text": "今天天氣很好"}]])
async def test_without_turns_no_turn_is_told(
    client: httpx.AsyncClient, account_db: AsyncSession, value: object
) -> None:
    """An item that is one text, one without any text, and a list nobody can read."""
    thread = None if isinstance(value, list) and isinstance(value[0], dict) else THREAD
    desk = await _tagged(client, account_db, value, [_span("1")], thread=thread)

    [told, _] = await told_by(desk.mine)

    assert told == {TAGGING: {"shape": "spans", "value": [_told()]}}


async def test_each_part_of_a_relation_has_its_own_turn(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 三元組的三個部分各自換."""
    triple = {
        "e1": part("早", utterance="a2"),
        "rel": {"text": "r", "utterance": "a3"},
        "e2": {"text": "嗯", "utterance": "CANARY"},
        "utterance": "CANARY",
    }
    desk = await talk_desk(
        client,
        account_db,
        [{"talk": TWICE, "ref": [triple]}, {"talk": TALK, "ref": [triple]}],
        RELATIONS,
        roles=ROLES,
        prefill_fields={RELATIONS: "ref"},
    )

    response = await desk.mine.ask(f"{QUEUE}/{desk.items[1]}")
    [twice, once] = [each[RELATIONS]["value"][0] for each in await told_by(desk.mine)]

    assert [once[end]["utterance"] for end in ("first", "relation", "second")] == [2, 3, None]
    assert [twice[end]["utterance"] for end in ("first", "relation", "second")] == [None, 3, None]
    assert once["second"] == {"text": "嗯", "position": None, "utterance": None}
    assert "CANARY" not in str(response.json()["data"]["prefills"])


# --- 沒有起訖的實體 ---------------------------------------------------------------------

LOOSE = [
    {"label": "PER", "text": "台北", "utterance": "a2", "note": "CANARY"},
    {"label": "PER", "text": "高雄"},
    _span("a2"),
]


async def test_entities_without_a_place_come_with_their_text(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 定位不到就不猜, the platform's half: it does not look for them."""
    records: list[dict[str, Any]] = [
        {"talk": TALK, "ref": LOOSE},
        {"talk": TALK, "ref": []},
        {"talk": "x", "ref": LOOSE},
    ]
    desk = await talk_desk(
        client, account_db, records, ENTITIES, roles=ROLES, prefill_fields=DECLARED
    )

    told = await told_by(desk.mine)

    loose = {**NOWHERE, "label": "PER"}
    assert told[0] == {
        ENTITIES: {
            "shape": "spans",
            "value": [
                {**loose, "text": "台北", "utterance": 2},
                {**loose, "text": "高雄", "utterance": None},
                _told(2),
            ],
        }
    }
    assert told[1] == {ENTITIES: {"shape": "empty", "value": []}}
    assert [each["utterance"] for each in told[2][ENTITIES]["value"]] == [None] * 3


async def test_a_task_that_is_no_dialogue_is_not_prefilled_with_them(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 一般文字的任務不變, and why is not told."""
    records = [{"talk": "台北", "ref": LOOSE}] * 2
    desk = await talk_desk(
        client, account_db, records, ENTITIES, roles=ROLES, thread=None, prefill_fields=DECLARED
    )

    assert await told_by(desk.mine) == [{}, {}]


async def test_a_dataset_from_before_is_not_prefilled_until_it_comes_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 以前匯入的對話串資料集."""
    records = [{"talk": TALK, "ref": LOOSE}] * 2
    desk = await talk_desk(
        client, account_db, records, ENTITIES, roles=ROLES, prefill_fields=DECLARED
    )
    again = await told_by(desk.mine)
    task = await account_db.get_one(Task, desk.mine.task.id, populate_existing=True)
    draft = await write_dataset(
        account_db, task.created_by_user_id, files=[records_file(records)], sealed=False
    )
    batch = DatasetImportBatch
    of_draft = batch.dataset_version_id == draft.version_id
    facts = await account_db.scalar(select(batch.public_column_facts).where(of_draft))
    assert facts is not None and facts["ref"].pop("unplaced") is True
    await account_db.execute(update(batch).where(of_draft).values(public_column_facts=facts))
    await bind_draft(account_db, desk.mine, draft.version_id, draft.items)

    before = [(await desk.mine.question(item))["prefills"] for item in draft.items]

    assert [set(each) for each in again] == [{ENTITIES}] * 2
    assert before == [[], []]


async def test_what_needs_a_place_for_every_mark_takes_none_without_one(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Neither from its output column nor from one that is declared."""
    records = [{"talk": TALK, "ref": LOOSE, "out": LOOSE}] * 2
    desk = await talk_desk(
        client,
        account_db,
        records,
        TAGGING,
        roles={**ROLES, "out": "output"},
        prefill_fields={TAGGING: "ref"},
    )

    assert await told_by(desk.mine) == [{}, {}]


# --- 不該帶入的 -------------------------------------------------------------------------


@pytest.mark.parametrize("place", [{"start": 0, "end": 1}, {}], ids=["with places", "without"])
async def test_the_dialogue_itself_cannot_be_declared(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    capture_logs: Callable[[Settings], io.StringIO],
    place: dict[str, int],
) -> None:
    """Scenario: 宣告的欄位就是對話串欄位: its turns have a member nobody points at."""
    talk = [{"no": 1, "text": "早安", "label": "CANARY-label", **place}] * 2
    records = [{"talk": talk, "ref": "x"}] * 2
    desk = await talk_desk(
        client, account_db, records, ENTITIES, roles=ROLES, prefill_fields={ENTITIES: "talk"}
    )
    log = capture_logs(app.state.settings)

    asked = [await desk.mine.ask(part) for part in (FRAME, QUEUE, f"{QUEUE}/{desk.items[0]}")]

    assert asked[-1].json()["data"]["prefills"] == []
    assert "CANARY" not in "".join(each.text for each in asked) + log.getvalue()


@pytest.mark.parametrize("role", ["output", None, ""])
async def test_only_a_shown_column_that_is_declared_gives_entities(
    client: httpx.AsyncClient, account_db: AsyncSession, role: str | None
) -> None:
    """Scenarios: 不從輸出欄位預填實體; 預填只讀宣告的欄位; 宣告欄位沒有用途也不預填."""
    marked = [{**each, "label": "CANARY-type", "text": "CANARY-text"} for each in LOOSE]
    placed = [{**_span("a2"), "label": "CANARY-type"}]
    records = [{"talk": TALK, "entities": marked, "links": placed, "y": "a"}] * 2
    roles = {"talk": "input", "y": "output"} | (
        {} if role is None else {"entities": role, "links": role}
    )
    for number, declared in enumerate(({}, {ENTITIES: "entities"}, {ENTITIES: "links"})):
        desk = await talk_desk(
            client,
            account_db,
            records,
            ENTITIES,
            RELATIONS,
            LABEL,
            roles=roles,
            email=f"a{number}@example.com",
            prefill_fields=declared,
        )

        response = await desk.mine.ask(f"{QUEUE}/{desk.items[0]}")

        told = [each["outputType"] for each in response.json()["data"]["prefills"]]
        assert told == [LABEL]
        assert "CANARY" not in response.text
        assert "entities" not in response.text
