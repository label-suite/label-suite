"""What a prefill says, and what is read, told and logged for it.

Spec annotation-prefill 「預填照資料的內容給」 and 「帶預填的題目仍在上限內」 (the queries).
"""

import io
import logging
from collections.abc import Callable, Mapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.task.models import Task
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.schemas import FieldRole
from app.modules.task.service.item_texts import ItemTextReader
from app.modules.task.workspace_settings import WorkspaceCatalog
from tests.support.annotation_prefills import (
    LABEL,
    MARK,
    RELATIONS,
    SPAN,
    TAGGING,
    bind_draft,
    part,
    prefilled,
    records_file,
    rows,
    sent_queries,
    told_by,
)
from tests.support.annotation_workspace import QUEUE, Workspace
from tests.support.bound_dataset import write_dataset
from tests.support.frozen_settings import settings_of
from tests.support.public_items import store_public_text

pytestmark = pytest.mark.integration

ROLES = {"text": "input", "y": "output"}


# --- 照資料的內容給 -----------------------------------------------------------------------


async def test_a_triple_without_positions_is_given_without_them(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S112][04-02-S300] The first word is in the text twice."""
    records = [{"text": "咖啡，咖啡", "y": [{"subj": "咖啡", "rel": "r", "obj": "b"}]}] * 2
    for number, more in enumerate(({}, {"input_type": "item_pair", "item_names": ["a", "b"]})):
        mine = await prefilled(
            client,
            account_db,
            records,
            [RELATIONS],
            ROLES,
            email=f"caller{number}@example.com",
            **more,
        )

        [told, _] = await told_by(mine)

        assert told[RELATIONS]["value"] == [
            {
                "first": {"text": "咖啡", "position": None, "utterance": None},
                "relation": {"text": "r", "position": None, "utterance": None},
                "second": {"text": "b", "position": None, "utterance": None},
                "relationType": None,
            }
        ]


async def test_segments_are_those_of_the_dataset(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S301][04-02-S302] A relation may go from one text of the pair to the other."""
    triple = {"e1": part("a", segment=0), "rel": "r", "e2": part("b", segment=1)}
    records = [{"text": "t", "more": "u", "y": [triple], "z": [{**SPAN, "segment": 1}]}] * 2
    roles = {"text": "input", "more": "input", "y": "output", "z": "output"}
    mine = await prefilled(client, account_db, records, [TAGGING, RELATIONS], roles)

    [told, _] = await told_by(mine)

    assert told[TAGGING]["value"] == [{**MARK, "segment": 1}]
    ends = told[RELATIONS]["value"][0]
    assert (ends["first"]["position"]["segment"], ends["second"]["position"]["segment"]) == (0, 1)


async def test_only_the_listed_content_gets_out(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只給列出的內容."""
    noted = {"note": "CANARY-note", "CANARY-key": 1}
    span = {**SPAN, **noted, "segment": "0", "label": "a\ud83d"}
    triple = {"e1": {**part("a\ud83d"), **noted}, "rel": {"text": "r", **noted}, "e2": "b", **noted}
    records = [{"text": "t", "CANARY-spans": [span], "CANARY-links": [triple]}] * 2
    roles = {"text": "input", "CANARY-spans": "output", "CANARY-links": "output"}
    mine = await prefilled(client, account_db, records, [TAGGING, RELATIONS], roles)

    response = await mine.ask(f"{QUEUE}/{mine.task.items[0]}")

    spans, links = response.json()["data"]["prefills"]
    assert spans["value"]["value"] == [{**MARK, "segment": -1, "label": "a�"}]
    assert links["value"]["value"][0]["first"]["text"] == "a�"
    assert "CANARY" not in response.text


async def test_every_character_of_a_text_is_kept(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只給列出的內容, the texts: ``U+0000``, blanks and an empty one stay as they are."""
    label = "a\x00b "
    triple = {"e1": part("\x00"), "rel": "", "e2": part("")}
    records = [{"text": "t", "label": label, "links": [triple]}] * 2
    roles = {"text": "input", "label": "output", "links": "output"}
    mine = await prefilled(client, account_db, records, [LABEL, RELATIONS], roles)

    [told, _] = await told_by(mine)

    assert told[LABEL] == {"shape": "label", "value": label}
    [link] = told[RELATIONS]["value"]
    texts = [link[name]["text"] for name in ("first", "relation", "second")]
    assert texts == ["\x00", "", ""]


async def test_a_prefilled_number_is_a_number_and_a_shown_one_its_spelling(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    content = b'[{"text": 1.10, "y": 1.10}, {"text": 2, "y": 20000000000000000000}]'
    file = records_file(rows(1, 2))
    file = type(file)(content, file.classification)
    mine = await prefilled(client, account_db, [file], ["single_dimension"], ROLES)

    first, second = [await mine.question(item) for item in mine.task.items]

    assert first["prefills"][0]["value"] == {"shape": "number", "value": 1.1}
    assert first["fields"][0]["text"] == "1.10"
    assert second["prefills"][0]["value"]["value"] == 2e19


@pytest.mark.parametrize("broken", ['"CANARY-value"', "null", "true"])
async def test_a_value_that_is_not_what_was_counted_is_an_error_without_content(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    capture_logs: Callable[[Settings], io.StringIO],
    broken: str,
) -> None:
    """Scenario: 存著的資料壞了."""
    roles = {"text": "input", "CANARY-score": "output"}
    records = [{"text": "t", "CANARY-score": 1}] * 2
    mine = await prefilled(client, account_db, records, ["single_dimension"], roles)
    task = await account_db.get_one(Task, mine.task.id, populate_existing=True)
    draft = await write_dataset(
        account_db, task.created_by_user_id, files=[records_file(records)], sealed=False
    )
    await store_public_text(
        account_db, draft.items[0], f'{{"text": "t", "CANARY-score": {broken}}}'
    )
    await bind_draft(account_db, mine, draft.version_id, draft.items)
    log = capture_logs(app.state.settings)

    response = await mine.ask(f"{QUEUE}/{draft.items[0]}")

    assert (response.status_code, response.json()["code"]) == (500, "INTERNAL_ERROR")
    assert "CANARY" not in response.text + log.getvalue()
    assert f"task={mine.task.id} datasetVersion={draft.version_id}" in log.getvalue()
    assert (await mine.question(draft.items[1]))["prefills"][0]["value"]["value"] == 1


async def test_incomplete_settings_leave_the_question_and_no_prefill(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 設定不完整時的外框, the question."""
    mine = await prefilled(client, account_db, rows("a", "b"), [LABEL], ROLES, output_configs={})

    question = await mine.question(mine.task.items[0])

    assert question["prefills"] == []
    assert question["fields"][0]["text"] == "t0"


# --- 沒有讀的 ---------------------------------------------------------------------------


async def _statements(app: FastAPI, mine: Workspace) -> list[str]:
    with sent_queries(app) as sent:
        await mine.question(mine.task.items[0])
    return [f"{query} {parameters}" for query, parameters in sent]


async def test_only_what_is_shown_or_prefills_is_read(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenarios: 題目裡完全沒有的; 帶預填的題目仍在上限內 (the number of queries)."""
    record = {"text": "t", "good": "a", "CANARY-two": 1, "CANARY-unused": "x"}
    records = [record, {**record, "CANARY-two": "mixed"}]
    roles = {"text": "input", "good": "output", "CANARY-two": "output"}

    def caller(number: int) -> Mapping[str, Any]:
        return {"email": f"caller{number}@example.com"}

    files = [records_file(records)]
    plain = await prefilled(client, account_db, files, [LABEL], {"text": "input"}, **caller(1))
    some = await prefilled(client, account_db, files, [LABEL], roles, **caller(2))
    many = await prefilled(
        client, account_db, [records_file(records * 200)], [LABEL], roles, **caller(3)
    )

    without, usual, large = [await _statements(app, each) for each in (plain, some, many)]

    assert [set(each) for each in await told_by(some)] == [{LABEL}] * 2
    assert len(usual) == len(without)
    assert len(large) == len(usual)
    everything = "\n".join([*without, *usual, *large])
    assert "CANARY" not in everything
    assert "dataset_item_private" not in everything
    assert "classification_manifest" not in everything
    assert sum("public_column_facts" in each for each in without) == 1


async def test_an_output_column_that_prefills_nothing_is_not_taken_out_of_the_item(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 題目拿得到的: an unused output column is not read.

    The database gives the whole public half of an item, so no statement can show it. What the
    reader hands on has to have the used columns alone.
    """
    record = {"text": "t", "ref": "r", "good": "a", "two": 1, "unused": "x"}
    mine = await prefilled(client, account_db, [record, {**record, "two": "mixed"}], [LABEL], {})
    task = await account_db.get_one(Task, mine.task.id, populate_existing=True)
    assert task.dataset_version_id is not None
    roles: dict[str, FieldRole] = {
        "text": "input",
        "ref": "evidence",
        "good": "output",
        "two": "output",
    }
    declarations = WorkspaceCatalog(OUTPUT_TYPE_CATALOG, OUTPUT_SETTINGS_CATALOG).declarations()

    content = await ItemTextReader(account_db).answering(
        settings_of(roles, outputs=[LABEL]),
        task.dataset_version_id,
        mine.task.items[0],
        declarations,
    )

    assert content.sources == {LABEL: "good"}
    assert content.values == {"text": "t", "ref": "r", "good": "a"}


async def test_nothing_of_a_prefill_is_logged(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> None:
    records = [{"text": "t", "CANARY-y": "CANARY-value"}] * 2
    roles = {"text": "input", "CANARY-y": "output"}
    mine = await prefilled(client, account_db, records, [LABEL], roles)
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG, logger="app")

    response = await mine.ask(f"{QUEUE}/{mine.task.items[0]}")

    [told] = response.json()["data"]["prefills"]
    assert told == {"outputType": LABEL, "value": {"shape": "label", "value": "CANARY-value"}}
    assert "CANARY-y" not in response.text

    messages = "\n".join(f"{r.getMessage()} {r.args}" for r in caplog.records)
    assert "CANARY" not in log.getvalue() + messages
