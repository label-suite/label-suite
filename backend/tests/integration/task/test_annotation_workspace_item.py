"""One question of the annotation workspace (spec annotation-workspace-access "題目只有輸入與背景
參考", "對話串只顯示設定指到的子欄位", "很大的內容仍然全文讀得到", "看不到的都是同一個找不到").

The datasets go through the real import, except for the values it would refuse.
"""

import io
import logging
import uuid
from collections.abc import Callable, Mapping, Sequence
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import event, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.dataset.models import DatasetVersion
from app.modules.task.answer_revision import decode
from app.modules.task.models import Task
from tests.factories.datasets import source_file
from tests.integration.dataset_rows import DIGEST, WHEN
from tests.support.annotation_list import exclude_slot, set_config, set_task
from tests.support.annotation_workspace import (
    FRAME,
    QUEUE,
    Workspace,
    add_workspace,
    part_path,
)
from tests.support.bound_dataset import write_dataset
from tests.support.dialogue import turn
from tests.support.public_items import store_public_text
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

THREAD = {"column": "talk", "text": "text", "speaker": "who", "turn_id": "no", "reply_to": None}


async def _with_items(
    client: httpx.AsyncClient,
    db: AsyncSession,
    records: Sequence[Mapping[str, Any]] | bytes,
    config: Mapping[str, Any],
    *,
    public: Sequence[str],
    answer: Sequence[str] = (),
) -> Workspace:
    """Return an annotator who has every record of an imported file, in its order."""
    file = source_file(
        records if isinstance(records, bytes) else list(records), public=public, answer=answer
    )
    mine = await add_workspace(client, db, [file])
    await set_config(db, mine.task.id, **config)
    await add_trial_round(db, mine.task.id, holders=[mine.member] * len(mine.task.items))
    return mine


async def _with_stored(
    client: httpx.AsyncClient, db: AsyncSession, texts: Sequence[str], config: Mapping[str, Any]
) -> tuple[Workspace, tuple[uuid.UUID, ...]]:
    """Return an annotator who has items with these public halves, which no import would take."""
    mine = await add_workspace(client, db)
    creator = (await db.get_one(Task, mine.task.id)).created_by_user_id
    draft = await write_dataset(db, creator, rows=len(texts), sealed=False)
    for item, text in zip(draft.items, texts, strict=True):
        await store_public_text(db, item, text)
    await db.execute(
        update(DatasetVersion)
        .where(DatasetVersion.id == draft.version_id)
        .values(state="sealed", content_digest=DIGEST, sealed_at=WHEN)
    )
    await set_task(db, mine.task.id, dataset_version_id=draft.version_id)
    await set_config(db, mine.task.id, **config)
    await add_trial_round(db, mine.task.id, holders=[mine.member] * len(texts))
    return mine, draft.items


# --- 拿得到的與拿不到的 -----------------------------------------------------------------

QUESTION = {"field_role_map": {"review": "input", "restaurant": "evidence", "label": "output"}}


async def test_a_question_has_its_inputs_and_references_in_full(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 題目拿得到的."""
    text = "甜點普通，\n  但是咖啡值得再來。 " * 500
    record = {
        "review": text,
        "restaurant": {"city": "臺北", "tags": ["a"]},
        "label": "CANARY-label",
        "source": "CANARY-source",
    }
    records = [{**record, "label": None}, record]
    mine = await _with_items(client, account_db, records, QUESTION, public=list(record))
    item = mine.task.items[1]

    response = await mine.ask(f"{QUEUE}/{item}")

    data = response.json()["data"]
    answer = data.pop("answer")
    assert decode(answer.pop("revision")).record_id is None
    assert answer == {
        "status": "pending",
        "savedAt": None,
        "outputs": None,
        "changeableAfterSubmission": True,
        "lock": None,
    }
    assert data == {
        "datasetItemId": str(item),
        "fields": [
            {"name": "review", "role": "input", "format": "text", "text": text, "turns": None},
            {
                "name": "restaurant",
                "role": "evidence",
                "format": "json",
                "text": '{\n  "city": "臺北",\n  "tags": [\n    "a"\n  ]\n}',
                "turns": None,
            },
        ],
        "prefills": [],
        "cycleNo": 1,
        "roundNo": 1,
    }
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" not in response.headers.get("Vary", "")
    assert "ETag" not in response.headers


async def test_what_is_marked_is_not_read_told_or_logged(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    """Scenarios: 題目裡完全沒有的; 對話串只顯示指到的子欄位 (the three responses and the log)."""
    marked = {"CANARY-label": "CANARY-1", "CANARY-source": "CANARY-2", "CANARY-gold": "CANARY-3"}
    talks: list[Any] = [
        [
            {"no": 1, "who": "A", "text": "hi", "CANARY-note": "CANARY-4"},
            {"no": 2, "who": {"CANARY-name": "CANARY-5"}, "text": "you"},
            "CANARY-6",
        ],
        {"text": "CANARY-7"},
        [[{"text": "CANARY-8"}], ["CANARY-9"]],
        ["CANARY-10", "CANARY-11"],
        None,
    ]
    mine = await _with_items(
        client,
        account_db,
        [{"talk": talk, **marked, "CANARY-label": talk and "CANARY-1"} for talk in talks],
        {
            "field_role_map": {"talk": "input", "CANARY-label": "output"},
            "thread_field_map": THREAD,
        },
        public=["talk", "CANARY-label", "CANARY-source"],
        answer=["CANARY-gold"],
    )
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG)
    sent: list[str] = []

    def keep(_conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        sent.append(f"{statement} {parameters}")

    engine = app.state.engine.sync_engine
    event.listen(engine, "before_cursor_execute", keep)
    try:
        questions = [await mine.ask(f"{QUEUE}/{item}") for item in mine.task.items]
        others = [await mine.ask(FRAME), await mine.ask(QUEUE)]
    finally:
        event.remove(engine, "before_cursor_execute", keep)

    shown = [each.json()["data"]["fields"] for each in questions]
    assert [len(fields) for fields in shown] == [1] * 5
    assert [each[0]["format"] for each in shown] == ["turns", "text", "turns", "turns", "text"]
    assert shown[0][0]["turns"] == [turn("hi", "A"), turn("you", number="2"), turn("", number="3")]
    assert [(each[0]["text"], each[0]["turns"] or []) for each in shown[1:]] == [("", [])] * 4
    rows = others[1].json()["data"]["items"]
    assert [(row["summary"], row["turnCount"]) for row in rows] == [("3 items", None)] + [
        (None, None)
    ] * 4
    told = "".join(f"{each.headers.multi_items()} {each.text}" for each in [*questions, *others])
    logged = log.getvalue() + "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
    for text in (told, logged, "\n".join(sent)):
        assert "CANARY" not in text


async def test_no_value_looks_the_same_whatever_the_reason(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有值的欄位."""
    records = [
        {"review": "x"},
        {"review": "x", "restaurant": None},
        {"review": "x", "restaurant": ""},
        {"review": "x", "restaurant": "y"},
    ]
    mine = await _with_items(client, account_db, records, QUESTION, public=["review", "restaurant"])

    *told, usual = [await mine.fields(item) for item in mine.task.items]

    assert told == [[("review", "input", "text", "x"), ("restaurant", "evidence", "text", "")]] * 3
    assert usual[1][3] == "y"


async def test_text_and_numbers_are_those_of_the_file(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 文字與數字照檔案的寫法."""
    stored = {
        "1.10": "1.10",
        "1e400": "1e400",
        "9" * 5000: "9" * 5000,
        '{"rating": 4.10}': '{\n  "rating": 4.10\n}',
        r'" two\nlines "': " two\nlines ",
        r'"a\ud800b"': "a�b",
        r'"a\u0000b"': "a\0b",
    }
    mine, items = await _with_stored(
        client,
        account_db,
        [f'{{"text": {value}}}' for value in stored],
        {"field_role_map": {"text": "input"}},
    )

    assert [(await mine.fields(item))[0][3] for item in items] == list(stored.values())
    summaries = [row["summary"] for row in (await mine.queue())["items"]]
    assert summaries[:3] == ["1.10", "1e400", "9" * 1000 + "…"]


@pytest.mark.parametrize("declared", [True, False])
async def test_the_fields_have_one_order(
    client: httpx.AsyncClient, account_db: AsyncSession, declared: bool
) -> None:
    """Scenario: 欄位的順序; settings without the order still read, the same for every item."""
    order = ["2", "1", "review_text", "ref"]
    roles = {"1": "input", "review_text": "input", "ref": "evidence", "2": "input"}
    records = [dict.fromkeys(order, "x"), dict.fromkeys(reversed(order), "y")]
    config = {"field_role_map": roles} | ({"field_order": order} if declared else {})
    mine = await _with_items(client, account_db, records, config, public=order)

    first, second = [[name for name, *_ in await mine.fields(item)] for item in mine.task.items]

    assert first == second
    assert sorted(first) == sorted(order)
    if declared:
        assert first == order


async def test_a_thread_that_is_one_text_is_shown_as_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 對話串的欄位整欄就是文字."""
    content = '[{"talk": "想改訂位時間"}, {"talk": 1.10}, {"talk": true}]'.encode()
    config = {"field_role_map": {"talk": "input"}, "thread_field_map": THREAD}
    mine = await _with_items(client, account_db, content, config, public=["talk"])

    texts = [(await mine.fields(item))[0][2:] for item in mine.task.items]
    rows = (await mine.queue())["items"]

    assert texts == [("text", "想改訂位時間"), ("text", "1.10"), ("text", "true")]
    assert [(row["summary"], row["turnCount"], row["speakerCount"]) for row in rows] == [
        (text, None, None) for _, text in texts
    ]


async def test_a_deep_value_of_one_megabyte_is_whole(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 層數很多的內容讀得到 (the 100 levels the import takes)."""
    depth = 99
    inner = "[" + ",".join(["1"] * 500_000) + "]"
    value = "[" * (depth - 1) + inner + "]" * (depth - 1)
    content = f'[{{"text": {value}}}, {{"text": 1}}]'.encode()
    mine = await _with_items(
        client, account_db, content, {"field_role_map": {"text": "input"}}, public=["text"]
    )

    response = await mine.ask(f"{QUEUE}/{mine.task.items[0]}")

    assert response.status_code == 200
    assert response.json()["data"]["fields"][0]["text"] == value
    assert len(response.content) <= 5 * 1024 * 1024


# --- 編號不顯示 -------------------------------------------------------------------------

ID_CASES: dict[str, tuple[dict[str, Any], str | None]] = {
    "no role": ({"field_role_map": {"review": "input"}}, None),
    "the title": ({"field_role_map": {"review": "input"}, "list_title": "id"}, None),
    "an input": ({"field_role_map": {"id": "input", "review": "input"}}, "input"),
    "a reference": ({"field_role_map": {"id": "evidence", "review": "input"}}, "evidence"),
}


@pytest.mark.parametrize("case", ID_CASES)
async def test_the_id_is_no_number_and_no_summary(
    client: httpx.AsyncClient, account_db: AsyncSession, case: str
) -> None:
    """[04-02-S377] Scenario: 標記員的摘要不顯示 id: 7th in the list, 3rd in one's own share."""
    config, role = ID_CASES[case]
    records = [{"id": f"absa-{n:03}", "review": "" if n == 1 else "x"} for n in range(1, 10)]
    # The seventh item of the list has to be ``absa-001``.
    records = [*records[1:7], records[0], *records[7:]]
    file = source_file(records, public=["id", "review"])
    mine = await add_workspace(client, account_db, [file])
    await set_config(account_db, mine.task.id, **config)
    other = mine.task.annotators[0]
    holders = [other, mine.member, other, other, mine.member, other, mine.member, other]
    await add_trial_round(account_db, mine.task.id, item_count=8, holders=holders)
    item = mine.task.items[6]

    frame, queue, question = [
        await mine.ask(part, **more)
        for part, more in (
            (FRAME, {"datasetItemId": str(item)}),
            (QUEUE, {}),
            (f"{QUEUE}/{item}", {}),
        )
    ]

    assert frame.json()["data"]["currentItem"] == {"datasetItemId": str(item), "position": 3}
    row = queue.json()["data"]["items"][2]
    assert (row["datasetItemId"], row["position"], row["summary"]) == (str(item), 3, None)
    assert "absa-" not in frame.text + queue.text
    assert [each["position"] for each in queue.json()["data"]["items"]] == [1, 2, 3]
    fields = question.json()["data"]["fields"]
    assert [(each["role"], each["text"]) for each in fields if each["name"] == "id"] == (
        [] if role is None else [(role, "absa-001")]
    )
    assert ("absa-001" in question.text) == (role is not None)


# --- 不是自己的 -------------------------------------------------------------------------


async def test_what_is_not_ones_own_is_the_same_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 不是自己的那一筆, and alike a task that cannot be seen."""
    mine = await add_workspace(client, account_db)
    task_id, items, other = mine.task.id, mine.task.items, mine.task.annotators[0]
    await add_trial_round(account_db, task_id, holders=[mine.member], ended=True)
    run = await add_trial_round(account_db, task_id, holders=[mine.member, other, mine.member])
    await exclude_slot(account_db, run.slots[2])

    refused = [
        await mine.ask(f"{QUEUE}/{item}")
        for item in (uuid.uuid4(), items[2], items[0], items[3], "CANARY-no-id")
    ]
    refused.append(await mine.ask(f"{QUEUE}/{items[1]}", runType="official_run"))
    hidden = part_path(uuid.uuid4(), f"{QUEUE}/{items[1]}")
    refused.append(
        await mine.browser.request(
            "GET", hidden, params={"runType": "dry_run"}, headers={"Accept-Language": "en"}
        )
    )

    told = []
    for each in refused:
        body = each.json()
        assert (each.status_code, body["code"]) == (404, "NOT_FOUND")
        del body["traceId"], body["timestamp"]
        told.append((body, sorted(each.headers)))
    assert all(each == told[0] for each in told)
    assert "CANARY" not in "".join(each.text for each in refused)
    assert (await mine.question(items[1]))["datasetItemId"] == str(items[1])
